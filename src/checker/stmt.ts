import { ArrowParam, ClassDecl, Expr, ForOfBinding, FuncDecl, StaticProp, Stmt, VarDecl } from "../ast.ts";
import { numberToString } from "../sys.ts";
import { hasSideEffect, repOfType, TExpr, TStmt, VarSym } from "../tir.ts";
import {
  arrayElem,
  assignmentReduced,
  hasMember,
  isExhaustiveSwitch,
  isLiteralTypeTsc,
  Narrowing,
  onlyMap,
  onlyTuples,
  removeUndefined,
  SYMBOL,
  Type,
  typeEquals,
  typesComparable,
  typeToString,
  UNDEFINED,
  UNKNOWN,
  widen,
} from "../types.ts";
import { rejectUnknown } from "./call.ts";
import { checkBaseReady, checkCtorEnd, classOf } from "./class.ts";
import { checkCond, condValue, equalityExpr } from "./cond.ts";
import {
  acceptsUndefined,
  Checked,
  coerce,
  coerceTo,
  condTest,
  Cx,
  Env,
  failed,
  LoopCtx,
  NEVER,
  report,
  reportReceiver,
  Scope,
  unparen,
  VarWrite,
} from "./context.ts";
import {
  assignedKey,
  cloneEnv,
  deadEnv,
  envEquals,
  forgetWrites,
  joinEnvs,
  narrowIn,
  narrowRef,
  setVar,
} from "./env.ts";
import { checkExpr, checkValue } from "./expr.ts";
import { lookup, newVarSym, predeclare, symbolMemberName, symbolVar } from "./names.ts";
import { checkAssignable, resolveType } from "./resolve.ts";

function withScope(cx: Cx): Scope {
  const s: Scope = { names: new Map(), parent: cx.scope };
  cx.scope = s;
  return s;
}

function popScope(cx: Cx, s: Scope): void {
  if (s.parent !== undefined) cx.scope = s.parent;
}

function checkBlock(cx: Cx, stmts: Stmt[], env: Env, out: TStmt[]): Env {
  return checkInScope(cx, withScope(cx), stmts, env, out);
}

function checkInScope(cx: Cx, s: Scope, stmts: Stmt[], env: Env, out: TStmt[]): Env {
  predeclare(cx, s, stmts, false);
  declareNestedFunctions(cx, stmts, out);
  let cur = env;
  for (const st of stmts) cur = checkStmt(cx, st, cur, out);
  popScope(cx, s);
  return cur;
}

function checkBody(cx: Cx, s: Stmt, env: Env, out: TStmt[]): Env {
  if (s.kind === "Block") return checkBlock(cx, s.body, env, out);
  return checkStmt(cx, s, env, out);
}

function checkVarDecl(cx: Cx, s: VarDecl, env: Env, out: TStmt[]): Env {
  const b = cx.scope.names.get(s.name);
  const annotated = s.type === undefined ? undefined : resolveType(cx, s.type);
  const value = s.init;
  if (value === undefined) {
    if (b === undefined || b.k !== "var" || annotated === undefined) return env;
    return checkUninitDecl(cx, b.sym, annotated, env, out);
  }
  const init0 = unparen(value);
  const c = s.decl === "const" && annotated === undefined && !(init0.kind === "Binary" && init0.op === "??")
    ? condValue(cx, value, env)
    : undefined;
  const init: Checked = c === undefined
    ? checkValue(cx, value, env, annotated)
    : { e: c.e, ty: c.ty, rep: c.rep };
  let alias: Narrowing | undefined = undefined;
  if (c !== undefined && c.n.k !== "none") alias = c.n;
  if (b === undefined || b.k !== "var") return env;
  const sym = b.sym;
  sym.alias = alias;
  const lit = init.ty[0];
  sym.keyName = s.decl === "const" && init.ty.length === 1 && lit !== undefined && lit.k === "num" &&
      lit.lit !== undefined
    ? numberToString(lit.lit)
    : undefined;
  const declared: Type = annotated !== undefined ? annotated : s.decl === "const" ? init.ty : widen(init.ty);
  if (annotated !== undefined) {
    checkAssignable(cx, value.pos, init.ty, declared);
  } else if (s.decl === "let" && init0.kind === "Ident" && typeEquals(init.ty, UNDEFINED)) {
    report(
      cx,
      value.pos,
      "a 'let' variable initialized with undefined needs a type annotation (tsc gives it an evolving type)",
    );
  }
  sym.declared = declared;
  markReady(cx, sym);
  if (
    s.decl === "const" && sym.isTopLevel && init0.kind === "Call" && init0.callee.kind === "Ident" &&
    init0.callee.name === "Symbol" && lookup(cx, "Symbol") === undefined
  ) {
    cx.freshSymbols.add(sym.id);
  }
  setVar(env, sym, assignmentReduced(declared, init.ty));
  out.push({ k: "decl", sym: sym, init: coerceTo(init, declared) });
  return env;
}

function nestedFunctionSym(cx: Cx, f: FuncDecl): VarSym | undefined {
  const b = cx.scope.names.get(f.name);
  if (b === undefined || b.k !== "var" || b.sym.declPos !== f.pos) return undefined;
  return b.sym;
}

// Declares a variable for each function that the block declares, before the block's statements, as Lua
// declares the variable of `local function f` before it creates the function (Lua 5.4 Reference Manual,
// 3.4.11), so that the functions can call themselves and each other. The parser has moved each
// declaration to where the function is created (hoistFunctions).
export function declareNestedFunctions(cx: Cx, stmts: Stmt[], out: TStmt[]): void {
  for (const s of stmts) {
    if (s.kind !== "FuncDecl") continue;
    const sym = nestedFunctionSym(cx, s);
    if (sym === undefined) continue;
    if (s.typeParams.length > 0) {
      report(cx, s.pos, "generic nested function declarations are not supported");
      continue;
    }
    sym.declared = resolveType(cx, { kind: "TFunc", params: s.params, ret: s.ret, pos: s.pos });
    sym.ready = true;
    cx.assigned.set("" + sym.declPos, true);
    out.push({ k: "decl", sym: sym, init: undefined });
  }
}

function checkNestedFunction(cx: Cx, f: FuncDecl, env: Env, out: TStmt[]): Env {
  const sym = nestedFunctionSym(cx, f);
  if (sym === undefined || f.typeParams.length > 0) return env;
  const params: ArrowParam[] = [];
  for (const p of f.params) {
    params.push({ name: p.name, type: p.type, optional: p.optional, rest: p.rest, init: p.init, pos: p.pos });
  }
  const arrow: Expr = {
    kind: "Arrow",
    params: params,
    ret: f.ret,
    body: f.body,
    expr: undefined,
    pos: f.pos,
  };
  const r = checkValue(cx, arrow, env, sym.declared);
  out.push({
    k: "expr",
    e: { k: "assign", target: { k: "var", sym: sym }, value: coerceTo(r, sym.declared) },
  });
  return env;
}

// A class member named [X] needs X to be a constant of type symbol. The class definition evaluates X
// (ECMA-262 15.7.14 ClassDefinitionEvaluation), so X must be declared before the class.
function checkComputedNames(cx: Cx, c: ClassDecl): void {
  for (const f of c.fields) checkComputedName(cx, f.name, f.pos);
  for (const m of c.methods) checkComputedName(cx, m.name, m.pos);
}

function checkComputedName(cx: Cx, name: string, pos: number): void {
  if (name.slice(0, 1) !== "[") return;
  const x = name.slice(1, -1);
  const b = lookup(cx, x);
  if (b !== undefined && b.k === "var" && !b.sym.ready) {
    report(cx, pos, "Block-scoped variable '" + x + "' used before its declaration.");
    return;
  }
  const sym = symbolVar(cx, x);
  if (sym === undefined) report(cx, pos, "A computed property name must be of type 'symbol'.");
  else symbolMemberName(cx, sym, pos);
}

function markReady(cx: Cx, sym: VarSym): void {
  sym.ready = true;
  const order = cx.topOrder.get(sym.id);
  if (order !== undefined) cx.topDone = order + 1;
}

function checkStaticProp(cx: Cx, p: StaticProp, sym: VarSym, env: Env, out: TStmt[]): void {
  const annotated = p.type === undefined ? undefined : resolveType(cx, p.type);
  const init = checkValue(cx, p.init, env, annotated);
  const declared = annotated !== undefined ? annotated : widen(init.ty);
  checkAssignable(cx, p.init.pos, init.ty, declared);
  sym.declared = declared;
  markReady(cx, sym);
  setVar(env, sym, assignmentReduced(declared, init.ty));
  out.push({ k: "decl", sym: sym, init: coerceTo(init, declared) });
}

function checkUninitDecl(cx: Cx, sym: VarSym, declared: Type, env: Env, out: TStmt[]): Env {
  sym.declared = declared;
  markReady(cx, sym);
  if (acceptsUndefined(declared)) {
    setVar(env, sym, assignmentReduced(declared, UNDEFINED));
    out.push({
      k: "decl",
      sym: sym,
      init: coerceTo({ e: { k: "undef" }, ty: UNDEFINED, rep: "val" }, declared),
    });
    return env;
  }
  sym.uninit = true;
  if (!env.dead) env.vars.delete(assignedKey(sym));
  out.push({ k: "decl", sym: sym, init: undefined });
  return env;
}

interface LoopPass {
  cond: TExpr | undefined;
  body: TStmt[];
  update: TExpr | undefined;
  back: Env;
  exit: Env;
  breaks: Env[];
}

function loopPass(
  cx: Cx,
  head: Env,
  cond: Expr | undefined,
  body: Stmt,
  update: Expr | undefined,
  binds: VarSym[],
): LoopPass {
  const env = cloneEnv(head);
  let condE: TExpr | undefined = undefined;
  let t = env;
  let exit = deadEnv();
  if (binds.length > 0) {
    exit = cloneEnv(env);
    for (const b of binds) setVar(env, b, b.declared);
  }
  if (cond !== undefined) {
    const c = checkCond(cx, cond, env);
    condE = condTest(c);
    t = c.t;
    exit = c.f;
  }
  const ctx: LoopCtx = { breaks: [], conts: [], isSwitch: false };
  cx.loops.push(ctx);
  const bodyOut: TStmt[] = [];
  const end = checkBody(cx, body, t, bodyOut);
  cx.loops.pop();
  const back = joinEnvs([end].concat(ctx.conts));
  let updateE: TExpr | undefined = undefined;
  if (update !== undefined) updateE = checkExpr(cx, update, back, true).e;
  return { cond: condE, body: bodyOut, update: updateE, back: back, exit: exit, breaks: ctx.breaks };
}

function checkLoop(
  cx: Cx,
  entry: Env,
  cond: Expr | undefined,
  body: Stmt,
  update: Expr | undefined,
  binds: VarSym[],
): { pass: LoopPass; after: Env } {
  let head = cloneEnv(entry);
  let iter = 0;
  while (iter < 100) {
    cx.dry += 1;
    const p = loopPass(cx, head, cond, body, update, binds);
    cx.dry -= 1;
    const next = joinEnvs([entry, p.back]);
    if (envEquals(next, head)) break;
    head = next;
    iter += 1;
  }
  const pass = loopPass(cx, head, cond, body, update, binds);
  return { pass: pass, after: joinEnvs([pass.exit].concat(pass.breaks)) };
}

function checkDoLoop(
  cx: Cx,
  entry: Env,
  body: Stmt,
  cond: Expr,
): { body: TStmt[]; cond: TExpr; after: Env } {
  let head = cloneEnv(entry);
  let iter = 0;
  while (true) {
    const last = iter >= 100;
    if (!last) cx.dry += 1;
    const ctx: LoopCtx = { breaks: [], conts: [], isSwitch: false };
    cx.loops.push(ctx);
    const bodyOut: TStmt[] = [];
    const end = checkBody(cx, body, cloneEnv(head), bodyOut);
    cx.loops.pop();
    const c = checkCond(cx, cond, joinEnvs([end].concat(ctx.conts)));
    if (last) return { body: bodyOut, cond: condTest(c), after: joinEnvs([c.f].concat(ctx.breaks)) };
    cx.dry -= 1;
    const next = joinEnvs([entry, c.t]);
    if (envEquals(next, head)) iter = 100;
    else {
      head = next;
      iter += 1;
    }
  }
}

export function checkStmt(cx: Cx, s: Stmt, env: Env, out: TStmt[]): Env {
  switch (s.kind) {
    case "VarDecl":
      return checkVarDecl(cx, s, env, out);
    case "FuncDecl":
      return checkNestedFunction(cx, s, env, out);
    case "TypeDecl":
    case "ClassAlias":
      return env;
    case "ClassDecl": {
      const b = cx.scope.names.get(s.name);
      if (b !== undefined && b.k === "class" && b.cls.decl === s) {
        checkBaseReady(cx, b.cls);
        checkComputedNames(cx, s);
        markReady(cx, b.cls.sym);
        for (const p of s.staticProps) {
          const sym = b.cls.staticProps.get(p.name);
          if (sym !== undefined) checkStaticProp(cx, p, sym, env, out);
        }
      }
      return env;
    }
    case "ExprStmt": {
      const r = checkExpr(cx, s.expr, env, true);
      out.push({ k: "expr", e: r.e });
      return env;
    }
    case "If": {
      const c = checkCond(cx, s.cond, env);
      const thenOut: TStmt[] = [];
      const envT = checkBody(cx, s.then, c.t, thenOut);
      const elseOut: TStmt[] = [];
      let envF = c.f;
      if (s.else !== undefined) envF = checkBody(cx, s.else, c.f, elseOut);
      out.push({ k: "if", cond: condTest(c), then: thenOut, els: elseOut });
      return joinEnvs([envT, envF]);
    }
    case "DoWhile": {
      const l = checkDoLoop(cx, env, s.body, s.cond);
      out.push({ k: "dowhile", body: l.body, cond: l.cond });
      return l.after;
    }
    case "While": {
      const l = checkLoop(cx, env, s.cond, s.body, undefined, []);
      const cond = l.pass.cond;
      out.push({ k: "while", cond: cond === undefined ? { k: "bool", v: true } : cond, body: l.pass.body });
      return l.after;
    }
    case "For": {
      const scope = withScope(cx);
      const initOut: TStmt[] = [];
      let cur = env;
      const init = s.init;
      if (init !== undefined) {
        if (init.kind === "VarList") {
          for (const d of init.decls) predeclare(cx, scope, [d], false);
          for (const d of init.decls) {
            const b = scope.names.get(d.name);
            if (b !== undefined && b.k === "var" && d.decl === "let") b.sym.forHead = true;
            cur = checkVarDecl(cx, d, cur, initOut);
          }
        } else {
          initOut.push({ k: "expr", e: checkExpr(cx, init, cur, true).e });
        }
      }
      const l = checkLoop(cx, cur, s.cond, s.body, s.update, []);
      popScope(cx, scope);
      out.push({ k: "for", init: initOut, cond: l.pass.cond, update: l.pass.update, body: l.pass.body });
      return l.after;
    }
    case "ForOf":
      return checkForOf(cx, s, env, out);
    case "Throw":
      return checkThrow(cx, s, env, out);
    case "Return": {
      let value: TExpr | undefined = undefined;
      const ret = cx.ret;
      const returned = s.value;
      if (ret === undefined) {
        if (returned !== undefined) {
          const r = checkExpr(cx, returned, env, true);
          if (r.rep === "void") out.push({ k: "expr", e: r.e });
          else if (!failed(r)) {
            report(
              cx,
              returned.pos,
              "Type '" + typeToString(r.ty) + "' is not assignable to type 'void'.",
            );
          }
        }
      } else if (returned === undefined) {
        if (acceptsUndefined(ret)) {
          value = coerceTo({ e: { k: "undef" }, ty: UNDEFINED, rep: "val" }, ret);
        } else {
          report(
            cx,
            s.pos,
            "A function whose declared type is '" + typeToString(ret) + "' must return a value.",
          );
        }
      } else {
        const r = checkValue(cx, returned, env, ret);
        checkAssignable(cx, returned.pos, r.ty, ret);
        value = coerceTo(r, ret);
      }
      checkCtorEnd(cx, env, s.pos);
      out.push({ k: "return", e: value });
      return deadEnv();
    }
    case "Break":
    case "Continue": {
      for (let i = cx.loops.length - 1; i >= 0; i--) {
        const ctx = cx.loops[i];
        if (ctx === undefined) break;
        if (s.kind === "Break") {
          ctx.breaks.push(cloneEnv(env));
          break;
        }
        if (!ctx.isSwitch) {
          ctx.conts.push(cloneEnv(env));
          break;
        }
      }
      out.push(s.kind === "Break" ? { k: "break" } : { k: "continue" });
      return deadEnv();
    }
    case "Switch":
      return checkSwitch(cx, s, env, out);
    case "Try":
      return checkTry(cx, s, env, out);
    case "Block": {
      const body: TStmt[] = [];
      const after = checkBlock(cx, s.body, env, body);
      out.push({ k: "block", body: body });
      return after;
    }
    case "Empty":
      return env;
  }
}

function checkThrow(cx: Cx, s: Stmt & { kind: "Throw" }, env: Env, out: TStmt[]): Env {
  const r = checkExpr(cx, s.value, env, false);
  if (failed(r)) return deadEnv();
  if (classOf(cx, r.ty) === undefined && !hasMember(r.ty, "unknown") && !typeEquals(r.ty, SYMBOL)) {
    report(
      cx,
      s.value.pos,
      "only 'throw new Error(message)' and throwing an instance of a class are supported",
    );
    return deadEnv();
  }
  out.push({ k: "throwval", e: coerce(r, "val") });
  return deadEnv();
}

function checkRegion(
  cx: Cx,
  s: Scope,
  stmts: Stmt[],
  env: Env,
  out: TStmt[],
): { end: Env; writes: VarWrite[] } {
  const outer = cx.assignedLog;
  const writes: VarWrite[] = [];
  cx.assignedLog = writes;
  const end = checkInScope(cx, s, stmts, env, out);
  cx.assignedLog = outer;
  if (outer !== undefined) {
    for (const w of writes) outer.push(w);
  }
  return { end: end, writes: writes };
}

function throwEnv(cx: Cx, entry: Env, writes: VarWrite[]): Env {
  const out = cloneEnv(entry);
  forgetWrites(cx, out, writes);
  return out;
}

function runFinalizer(cx: Cx, finalizer: Stmt[], entry: Env): Env {
  if (entry.dead) return entry;
  cx.dry += 1;
  const end = checkBlock(cx, finalizer, cloneEnv(entry), []);
  cx.dry -= 1;
  return end;
}

function throughFinalizer(cx: Cx, finalizer: Stmt[], envs: Env[], from: number, to: number): Env[] {
  const passed: Env[] = [];
  for (let j = from; j < to; j++) {
    const e = envs[j];
    if (e !== undefined) passed.push(runFinalizer(cx, finalizer, e));
  }
  return envs.slice(0, from).concat(passed).concat(envs.slice(to));
}

function checkTry(cx: Cx, s: Stmt & { kind: "Try" }, env: Env, out: TStmt[]): Env {
  const jumps: { breaks: number; conts: number }[] = [];
  for (const l of cx.loops) jumps.push({ breaks: l.breaks.length, conts: l.conts.length });
  const body: TStmt[] = [];
  const b = checkRegion(cx, withScope(cx), s.body, cloneEnv(env), body);
  const caught = throwEnv(cx, env, b.writes);
  let thrown = caught;
  let handlerEnd = deadEnv();
  let handler: { sym: VarSym | undefined; body: TStmt[] } | undefined = undefined;
  const clause = s.handler;
  if (clause !== undefined) {
    const scope = withScope(cx);
    const param = clause.param;
    let sym: VarSym | undefined = undefined;
    if (param !== undefined) {
      sym = newVarSym(cx, param.name, false, false, param.pos);
      sym.declared = UNKNOWN;
      sym.ready = true;
      scope.names.set(param.name, { k: "var", sym: sym });
    }
    const handlerOut: TStmt[] = [];
    const h = checkRegion(cx, scope, clause.body, cloneEnv(caught), handlerOut);
    handlerEnd = h.end;
    thrown = throwEnv(cx, caught, h.writes);
    handler = { sym: sym, body: handlerOut };
  }
  const normal = joinEnvs([b.end, handlerEnd]);
  const fin = s.finalizer;
  if (fin === undefined) {
    out.push({ k: "try", body: body, handler: handler, finalizer: undefined });
    return normal;
  }
  const exits: { breaks: number; conts: number }[] = [];
  for (const l of cx.loops) exits.push({ breaks: l.breaks.length, conts: l.conts.length });
  const finOut: TStmt[] = [];
  checkBlock(cx, fin, joinEnvs([normal, thrown]), finOut);
  for (let i = 0; i < jumps.length; i++) {
    const l = cx.loops[i];
    const from = jumps[i];
    const to = exits[i];
    if (l === undefined || from === undefined || to === undefined) continue;
    l.breaks = throughFinalizer(cx, fin, l.breaks, from.breaks, to.breaks);
    l.conts = throughFinalizer(cx, fin, l.conts, from.conts, to.conts);
  }
  out.push({ k: "try", body: body, handler: handler, finalizer: finOut });
  return runFinalizer(cx, fin, normal);
}

function checkSwitch(cx: Cx, s: Stmt & { kind: "Switch" }, env: Env, out: TStmt[]): Env {
  const disc0 = unparen(s.disc);
  if (disc0.kind === "Unary" && disc0.op === "typeof") {
    report(
      cx,
      s.disc.pos,
      "switch on 'typeof' is not supported (tsc narrows the operand by the case values)",
    );
  } else if (disc0.kind === "Bool" && disc0.value) {
    report(cx, s.disc.pos, "'switch (true)' is not supported (tsc narrows by the conditions of the cases)");
  }
  const d = checkExpr(cx, s.disc, env, false);
  rejectUnknown(cx, d.ty, s.disc.pos, "switching on");
  const ref = narrowRef(cx, s.disc, env);
  const sym = newVarSym(cx, "switch", true, false, s.pos);
  sym.declared = d.ty;
  sym.ready = true;
  const discRead: Checked = { e: { k: "var", sym: sym }, ty: d.ty, rep: repOfType(d.ty) };
  const discLiteral = isLiteralTypeTsc(d.ty);
  const types: Type[] = [];
  const tests: (TExpr | undefined)[] = [];
  let hasDefault = false;
  for (const c of s.clauses) {
    const test = c.test;
    if (test === undefined) {
      hasDefault = true;
      types.push(NEVER);
      tests.push(undefined);
      continue;
    }
    const r = checkExpr(cx, test, cloneEnv(env), false);
    if (hasSideEffect(r.e)) report(cx, test.pos, "case expressions with side effects are not supported");
    const bothLiteral = discLiteral && isLiteralTypeTsc(r.ty);
    const caseT = bothLiteral ? r.ty : widen(r.ty);
    const discT = bothLiteral ? d.ty : widen(d.ty);
    if (!caseComparable(caseT, discT)) {
      report(
        cx,
        test.pos,
        "Type '" + typeToString(caseT) + "' is not comparable to type '" + typeToString(discT) + "'.",
      );
    } else if (hasMember(d.ty, "map") && hasMember(r.ty, "map")) {
      report(cx, test.pos, "comparing Maps is not supported");
    }
    types.push(r.ty);
    tests.push(equalityExpr("===", discRead, r));
  }
  const exhaustive = !hasDefault && isExhaustiveSwitch(d.ty, types);
  const ctx: LoopCtx = { breaks: [], conts: [], isSwitch: true };
  cx.loops.push(ctx);
  const bodies: TStmt[][] = [];
  let fall = deadEnv();
  let i = 0;
  while (i < s.clauses.length) {
    const start = i;
    let clause = s.clauses[i];
    while (clause !== undefined && clause.body.length === 0 && i + 1 < s.clauses.length) {
      bodies.push([]);
      i += 1;
      clause = s.clauses[i];
    }
    if (clause === undefined) break;
    const entry = cloneEnv(env);
    if (ref !== undefined) {
      narrowIn(entry, ref, { k: "clause", types: types, start: start, end: i + 1 }, true);
    }
    const body: TStmt[] = [];
    fall = checkBlock(cx, clause.body, joinEnvs([entry, fall]), body);
    bodies.push(body);
    i += 1;
  }
  cx.loops.pop();
  const exits = [fall].concat(ctx.breaks);
  if (!hasDefault && !exhaustive) {
    const none = cloneEnv(env);
    if (ref !== undefined) narrowIn(none, ref, { k: "clause", types: types, start: 0, end: 0 }, true);
    exits.push(none);
  }
  out.push({
    k: "switch",
    sym: sym,
    init: coerceTo(d, d.ty),
    tests: tests,
    bodies: bodies,
    exhaustive: exhaustive,
  });
  return joinEnvs(exits);
}

function caseComparable(caseT: Type, discT: Type): boolean {
  if (caseT.length === 0 || discT.length === 0 || typeEquals(caseT, UNDEFINED)) return true;
  return typesComparable(discT, caseT);
}

function iterationCall(e: Expr): { object: Expr; name: "keys" | "values"; pos: number } | undefined {
  const u = unparen(e);
  if (u.kind !== "Call" || u.args.length !== 0 || u.callee.kind !== "Member") return undefined;
  const name = u.callee.name;
  if (name !== "keys" && name !== "values") return undefined;
  return { object: u.callee.object, name: name, pos: u.callee.pos };
}

function loopVar(cx: Cx, scope: Scope, s: Stmt & { kind: "ForOf" }, name: string, pos: number): VarSym {
  const sym = newVarSym(cx, name, s.decl === "const", false, pos);
  scope.names.set(name, { k: "var", sym: sym });
  return sym;
}

// `for (const [a, b] of arr)` over an array of tuples declares a and b as `const t = element; const a = t[0]; const b =
// t[1]`, as the lowering of a destructuring declaration does (lowerPattern). For a Map it is the entries loop.
function arrayPairLoop(
  s: Stmt & { kind: "ForOf" },
  b: ForOfBinding & { kind: "Pair" },
): Stmt & { kind: "ForOf" } {
  const t = "0p" + b.keyPos;
  const read = (name: string, pos: number, i: number): Stmt => ({
    kind: "VarDecl",
    decl: s.decl,
    name: name,
    type: undefined,
    init: {
      kind: "Index",
      object: { kind: "Ident", name: t, pos: pos },
      index: { kind: "Num", value: i, pos: pos },
      pos: pos,
    },
    exported: false,
    pos: pos,
  });
  const body: Stmt[] = [read(b.key, b.keyPos, 0), read(b.value, b.valuePos, 1), s.body];
  return {
    kind: "ForOf",
    decl: s.decl,
    binding: { kind: "Name", name: t, pos: b.keyPos },
    iter: s.iter,
    body: { kind: "Block", body: body, pos: s.body.pos },
    pos: s.pos,
  };
}

function checkForOf(cx: Cx, s: Stmt & { kind: "ForOf" }, env: Env, out: TStmt[], pre?: Checked): Env {
  const pair = s.binding;
  if (pair.kind === "Pair" && pre === undefined && iterationCall(s.iter) === undefined) {
    const iter = checkExpr(cx, s.iter, env, false);
    const elem = failed(iter) ? undefined : arrayElem(iter.ty);
    const tuples = elem !== undefined && onlyTuples(elem);
    return checkForOf(cx, tuples ? arrayPairLoop(s, pair) : s, env, out, iter);
  }
  const scope = withScope(cx);
  const b = s.binding;
  const syms: VarSym[] = [];
  if (b.kind === "Name") syms.push(loopVar(cx, scope, s, b.name, b.pos));
  else {
    syms.push(loopVar(cx, scope, s, b.key, b.keyPos));
    if (b.value === b.key) {
      report(cx, b.valuePos, "Cannot redeclare block-scoped variable '" + b.value + "'.");
    } else syms.push(loopVar(cx, scope, s, b.value, b.valuePos));
  }
  const call = iterationCall(s.iter);
  const iter = pre ?? checkExpr(cx, call === undefined ? s.iter : call.object, env, false);
  let kind: "array" | "entries" | "keys" | "values" = "array";
  if (call !== undefined) {
    kind = call.name;
    if (
      !failed(iter) && !reportReceiver(cx, iter, call.pos) && (iter.rep !== "map" || onlyMap(iter.ty)?.set)
    ) {
      report(
        cx,
        call.pos,
        "method '" + call.name + "' is not supported on type '" + typeToString(widen(iter.ty)) + "'",
      );
    }
  } else if (iter.rep === "map") {
    kind = onlyMap(iter.ty)?.set ? "keys" : "entries";
  }
  const pairOnly = "destructuring in for-of is only supported for the entries of a Map";
  if (kind === "array") {
    if (b.kind === "Pair") report(cx, b.keyPos, pairOnly);
    const elem = arrayElem(iter.ty);
    if (elem === undefined && !failed(iter) && !reportReceiver(cx, iter, s.iter.pos)) {
      if (iter.rep === "str") {
        report(cx, s.iter.pos, "for-of over strings is not supported");
      } else {
        report(
          cx,
          s.iter.pos,
          "Type '" + typeToString(iter.ty) +
            "' must have a '[Symbol.iterator]()' method that returns an iterator.",
        );
      }
    }
    for (const sym of syms) sym.declared = elem === undefined ? NEVER : elem;
  } else {
    const m = iter.rep === "map" ? onlyMap(iter.ty) : undefined;
    if (m === undefined && iter.rep === "map") {
      report(cx, s.iter.pos, "iterating a union of Map types is not supported");
    }
    if (kind === "entries" && b.kind === "Name") {
      report(
        cx,
        s.iter.pos,
        "iterating a Map is only supported with the destructuring 'for (const [key, value] of map)' (zelk " +
          "does not give a Map entry the tuple type [key, value])",
      );
    } else if (kind !== "entries" && b.kind === "Pair") {
      report(cx, b.keyPos, pairOnly);
    }
    const key = syms[0];
    if (key !== undefined && m !== undefined) key.declared = kind === "values" ? m.value : m.key;
    const value = syms[1];
    if (value !== undefined && m !== undefined) value.declared = m.value;
  }
  for (const sym of syms) sym.ready = true;
  const l = checkLoop(cx, env, undefined, s.body, undefined, syms);
  popScope(cx, scope);
  const first = syms[0];
  if (kind === "array") {
    if (first !== undefined) out.push({ k: "forof", sym: first, iter: iter.e, body: l.pass.body });
  } else if (kind === "entries") {
    out.push({ k: "mapforof", key: first, value: syms[1], iter: iter.e, body: l.pass.body });
  } else if (kind === "keys") {
    out.push({ k: "mapforof", key: first, value: undefined, iter: iter.e, body: l.pass.body });
  } else {
    out.push({ k: "mapforof", key: undefined, value: first, iter: iter.e, body: l.pass.body });
  }
  return l.after;
}

function hasReturn(stmts: Stmt[]): boolean {
  for (const s of stmts) {
    if (stmtHasReturn(s)) return true;
  }
  return false;
}

function stmtHasReturn(s: Stmt): boolean {
  switch (s.kind) {
    case "Return":
      return true;
    case "If":
      return stmtHasReturn(s.then) || (s.else !== undefined && stmtHasReturn(s.else));
    case "While":
    case "DoWhile":
    case "For":
    case "ForOf":
      return stmtHasReturn(s.body);
    case "Block":
      return hasReturn(s.body);
    case "Switch":
      for (const c of s.clauses) {
        if (hasReturn(c.body)) return true;
      }
      return false;
    case "Try":
      return hasReturn(s.body) || (s.handler !== undefined && hasReturn(s.handler.body)) ||
        (s.finalizer !== undefined && hasReturn(s.finalizer));
    default:
      return false;
  }
}

// Gives each parameter that has a default value and receives undefined that value, as ECMA-262
// IteratorBindingInitialization does for a SingleNameBinding with an Initializer: the parameter's name is
// bound to a new variable of the parameter's type, which TypeScript's ES5 emit does in place with
// `if (p === void 0) { p = init; }`. The new variable's type is the parameter's type without undefined.
export function bindDefaults(
  cx: Cx,
  syms: VarSym[],
  inits: (Expr | undefined)[],
  env: Env,
  out: TStmt[],
): Env {
  for (let i = 0; i < inits.length; i++) {
    const value = inits[i];
    const incoming = syms[i];
    if (value === undefined || incoming === undefined) continue;
    const t = removeUndefined(incoming.declared);
    const init = checkValue(cx, value, env, t);
    checkAssignable(cx, value.pos, init.ty, t);
    if (!hasMember(incoming.declared, "undef")) continue;
    const sym = newVarSym(cx, incoming.name, false, false, incoming.declPos);
    sym.declared = t;
    sym.ready = true;
    const rep = repOfType(t);
    const arg: Checked = { e: { k: "var", sym: incoming }, ty: t, rep: repOfType(incoming.declared) };
    out.push({
      k: "decl",
      sym: sym,
      init: {
        k: "cond",
        cond: { k: "isundef", e: { k: "var", sym: incoming } },
        then: coerceTo(init, t),
        els: coerce(arg, rep),
        rep: rep,
      },
    });
    setVar(env, sym, t);
    cx.scope.names.set(incoming.name, { k: "var", sym: sym });
  }
  return env;
}

export function checkFunctionEnd(
  cx: Cx,
  env: Env,
  stmts: Stmt[],
  ret: Type | undefined,
  pos: number,
  body: TStmt[],
): void {
  if (env.dead || ret === undefined) return;
  const explicit = hasReturn(stmts);
  if (typeEquals(ret, UNDEFINED) || (explicit && acceptsUndefined(ret))) {
    body.push({ k: "return", e: coerceTo({ e: { k: "undef" }, ty: UNDEFINED, rep: "val" }, ret) });
  } else if (!explicit) {
    report(
      cx,
      pos,
      "A function whose declared type is neither 'undefined', 'void', nor 'any' must return a value.",
    );
  } else {
    report(
      cx,
      pos,
      "Function lacks ending return statement and return type does not include 'undefined'.",
    );
  }
}
