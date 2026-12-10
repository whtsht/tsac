// Statements: declarations, blocks, loops and switch statements.

import { Expr, StaticProp, Stmt, VarDecl } from "../ast.ts";
import { numberToString } from "../sys.ts";
import { hasSideEffect, repOfType, TExpr, TStmt, VarSym } from "../tir.ts";
import {
  arrayElem,
  assignable,
  assignmentReduced,
  hasMember,
  isExhaustiveSwitch,
  isLiteralTypeTsc,
  Narrowing,
  onlyMap,
  Type,
  typeEquals,
  typesComparable,
  typeToString,
  UNDEFINED,
  widen,
} from "../types.ts";
import { acceptsUndefined, rejectUnknown } from "./call.ts";
import { checkBaseReady, checkCtorEnd, classOf } from "./class.ts";
import { checkCond, condValue, equalityExpr } from "./cond.ts";
import {
  Checked,
  coerceTo,
  condTest,
  Cx,
  Env,
  failed,
  LoopCtx,
  NEVER,
  receiverError,
  report,
  Scope,
  unparen,
} from "./context.ts";
import { assignedKey, cloneEnv, deadEnv, envEquals, joinEnvs, narrowIn, narrowRef, setVar } from "./env.ts";
import { checkExpr, checkValue } from "./expr.ts";
import { lookup, newVarSym, predeclare } from "./names.ts";
import { invarianceNote, resolveType } from "./resolve.ts";

function withScope(cx: Cx): Scope {
  const s: Scope = { names: new Map(), parent: cx.scope };
  cx.scope = s;
  return s;
}

function popScope(cx: Cx, s: Scope): void {
  if (s.parent !== undefined) cx.scope = s.parent;
}

function checkBlock(cx: Cx, stmts: Stmt[], env: Env, out: TStmt[]): Env {
  const s = withScope(cx);
  predeclare(cx, s, stmts, false);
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
  // tsc does not inline `??` through aliases, and its right operand needs a contextual type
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
    if (!assignable(init.ty, declared)) {
      report(
        cx,
        value.pos,
        "Type '" + typeToString(init.ty) + "' is not assignable to type '" + typeToString(declared) + "'." +
          invarianceNote(init.ty, declared),
      );
    }
  } else {
    if (s.decl === "let" && init0.kind === "Ident" && typeEquals(init.ty, UNDEFINED)) {
      report(
        cx,
        value.pos,
        "a 'let' variable initialized with undefined needs a type annotation (tsc gives it an evolving type)",
      );
    }
  }
  sym.declared = declared;
  sym.ready = true;
  const order = cx.topOrder.get(sym.id);
  if (order !== undefined) cx.topDone = order + 1;
  setVar(env, sym, assignmentReduced(declared, init.ty));
  out.push({ k: "decl", sym: sym, init: coerceTo(init, declared) });
  return env;
}

// The initializer of a static property, which runs after the class declaration and the initializers of
// the static properties before it. As in tsc, a static property without a type annotation has the
// widened type of its initializer.
function checkStaticProp(cx: Cx, p: StaticProp, sym: VarSym, env: Env, out: TStmt[]): void {
  const annotated = p.type === undefined ? undefined : resolveType(cx, p.type);
  const init = checkValue(cx, p.init, env, annotated);
  const declared = annotated !== undefined ? annotated : widen(init.ty);
  if (!assignable(init.ty, declared)) {
    report(
      cx,
      p.init.pos,
      "Type '" + typeToString(init.ty) + "' is not assignable to type '" + typeToString(declared) + "'." +
        invarianceNote(init.ty, declared),
    );
  }
  sym.declared = declared;
  sym.ready = true;
  const order = cx.topOrder.get(sym.id);
  if (order !== undefined) cx.topDone = order + 1;
  setVar(env, sym, assignmentReduced(declared, init.ty));
  out.push({ k: "decl", sym: sym, init: coerceTo(init, declared) });
}

// `let x: T;`. As in tsc, x holds undefined when T includes undefined. Otherwise x may be read only where
// it is definitely assigned (tsc reports other reads as used before being assigned).
function checkUninitDecl(cx: Cx, sym: VarSym, declared: Type, env: Env, out: TStmt[]): Env {
  sym.declared = declared;
  sym.ready = true;
  const order = cx.topOrder.get(sym.id);
  if (order !== undefined) cx.topDone = order + 1;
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
  // Each run of the declaration, as in each iteration of a loop, creates an unassigned variable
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

// One pass over a loop. `binds` are the variables of a for-of loop: the loop can end before any
// iteration, and every iteration assigns new values to the variables.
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

// `do body while (cond);`. The body runs first; continue goes to the condition, whose true branch goes
// back to the body.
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
      // Bodies are checked after all top-level statements
      return env;
    case "TypeDecl":
      // Resolved before the statements are checked (resolveTypes)
      return env;
    case "ClassDecl": {
      // The bodies are checked after all top-level statements. JavaScript initializes the class binding
      // here.
      const b = cx.scope.names.get(s.name);
      if (b !== undefined && b.k === "class" && b.cls.decl === s) {
        checkBaseReady(cx, b.cls);
        b.cls.sym.ready = true;
        const order = cx.topOrder.get(b.cls.sym.id);
        if (order !== undefined) cx.topDone = order + 1;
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
        if (init.kind === "VarDecl") {
          predeclare(cx, scope, [init], false);
          const b = scope.names.get(init.name);
          if (b !== undefined && b.k === "var" && init.decl === "let") b.sym.forHead = true;
          cur = checkVarDecl(cx, init, cur, initOut);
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
        // As in tsc, a void function may return the result of a void call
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
        if (!assignable(r.ty, ret)) {
          report(
            cx,
            returned.pos,
            "Type '" + typeToString(r.ty) + "' is not assignable to type '" + typeToString(ret) + "'." +
              invarianceNote(r.ty, ret),
          );
        }
        value = coerceTo(r, ret);
      }
      checkCtorEnd(cx, env, s.pos);
      out.push({ k: "return", e: value });
      return deadEnv();
    }
    case "Break":
    case "Continue": {
      // break leaves the innermost loop or switch, continue the innermost loop (the parser checks that
      // there is one)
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

// try/catch is not supported, so a thrown exception ends the program. Only Error objects are thrown,
// with a message that is a string.
function checkThrow(cx: Cx, s: Stmt & { kind: "Throw" }, env: Env, out: TStmt[]): Env {
  const v = unparen(s.value);
  if (
    v.kind !== "New" || v.callee !== "Error" || lookup(cx, "Error") !== undefined || v.typeArgs !== undefined
  ) {
    const r = checkExpr(cx, s.value, env, false);
    if (failed(r)) return deadEnv();
    if (classOf(cx, r.ty) === undefined) {
      report(
        cx,
        s.value.pos,
        "only 'throw new Error(message)' and throwing an instance of a class are supported",
      );
      return deadEnv();
    }
    out.push({ k: "throwobj", e: r.e });
    return deadEnv();
  }
  if (v.args.length > 1) {
    report(cx, v.pos, "Expected 0-1 arguments, but got " + v.args.length + ".");
    return deadEnv();
  }
  const a = v.args[0];
  let message: TExpr | undefined = undefined;
  if (a !== undefined) {
    const r = checkExpr(cx, a, env, false);
    if (r.rep !== "str" && !failed(r)) report(cx, a.pos, "the message of an Error must be a string");
    message = r.e;
  }
  out.push({ k: "throw", message: message });
  return deadEnv();
}

// tsc narrows the discriminant reference in each clause (narrowTypeBySwitchOnDiscriminant) and, when
// it is a discriminant property, also its object. A clause with an empty body forms a group with the
// next clause: control enters the body of a group from the switch, when one of the group's cases
// matches, or by falling through from the previous group (tsc's bindCaseBlock). Without a default
// clause, control also leaves the switch when no case matches, unless the case values cover the
// discriminant's type (isExhaustiveSwitchStatement).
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
      // tsc's getSwitchClauseTypes gives never for the default clause
      types.push(NEVER);
      tests.push(undefined);
      continue;
    }
    // The case expressions have no side effects, so the environment does not change
    const r = checkExpr(cx, test, cloneEnv(env), false);
    if (hasSideEffect(r.e)) report(cx, test.pos, "case expressions with side effects are not supported");
    // tsc (checkSwitchStatement) compares literal types as they are and other types after widening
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

// tsc reports TS2678 unless the discriminant's type is comparable to the case's type, which holds when
// the case's type is undefined (isTypeEqualityComparableTo), or the case's type is comparable to the
// discriminant's type; never is comparable to every type
function caseComparable(caseT: Type, discT: Type): boolean {
  if (caseT.length === 0 || discT.length === 0 || typeEquals(caseT, UNDEFINED)) return true;
  return typesComparable(discT, caseT);
}

// `x.keys()` or `x.values()` as the iterated expression of for-of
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

// for-of over an array, over the entries of a Map (`for (const [key, value] of map)`), or over the
// keys or the values of a Map (`map.keys()`, `map.values()`)
function checkForOf(cx: Cx, s: Stmt & { kind: "ForOf" }, env: Env, out: TStmt[]): Env {
  // The iterated expression is evaluated in the scope of the loop variables, which are not yet
  // initialized there: `for (const x of x)` throws a ReferenceError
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
  const iter = checkExpr(cx, call === undefined ? s.iter : call.object, env, false);
  let kind: "array" | "entries" | "keys" | "values" = "array";
  if (call !== undefined) {
    kind = call.name;
    const recvErr = receiverError(iter);
    if (!failed(iter) && recvErr !== undefined) report(cx, call.pos, recvErr);
    else if (!failed(iter) && iter.rep !== "map") {
      report(
        cx,
        call.pos,
        "method '" + call.name + "' is not supported on type '" + typeToString(widen(iter.ty)) + "'",
      );
    }
  } else if (iter.rep === "map") {
    kind = "entries";
  }
  const pairOnly = "destructuring in for-of is only supported for the entries of a Map";
  if (kind === "array") {
    if (b.kind === "Pair") report(cx, b.keyPos, pairOnly);
    const elem = arrayElem(iter.ty);
    if (elem === undefined && !failed(iter)) {
      const recvErr = receiverError(iter);
      if (recvErr !== undefined) {
        report(cx, s.iter.pos, recvErr);
      } else if (iter.rep === "str") {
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
        "iterating a Map is only supported with the destructuring 'for (const [key, value] of map)' (tsac " +
          "has no tuple types)",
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
    default:
      return false;
  }
}

// The end of the body stmts of a function with return type ret (undefined for void), reached with env.
// tsc (checkAllCodePathsInNonVoidFunctionReturnOrThrow): a function returning exactly undefined needs no
// return statement; otherwise one without any return statement must not reach its end, and one with
// return statements may reach its end if its return type accepts undefined. In that case the return of
// undefined is appended to body.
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
