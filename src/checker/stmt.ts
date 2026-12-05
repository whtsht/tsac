// Statements: declarations, blocks, loops and switch statements.

import { Expr, Stmt, VarDecl } from "../ast.ts";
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
  Type,
  typeEquals,
  typesComparable,
  typeToString,
  UNDEFINED,
  widen,
} from "../types.ts";
import { acceptsUndefined, rejectUnknown } from "./call.ts";
import { checkCond, condValue, equalityExpr } from "./cond.ts";
import {
  Checked,
  coerceTo,
  Cx,
  Env,
  failed,
  LoopCtx,
  NEVER,
  report,
  requireBoolean,
  Scope,
  unparen,
} from "./context.ts";
import { cloneEnv, deadEnv, envEquals, joinEnvs, narrowIn, narrowRef, setVar } from "./env.ts";
import { checkExpr, checkValue } from "./expr.ts";
import { newVarSym, predeclare } from "./names.ts";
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
  let init: Checked;
  let alias: Narrowing | undefined = undefined;
  const init0 = unparen(s.init);
  // tsc does not inline `??` through aliases, and its right operand needs a contextual type
  if (s.decl === "const" && annotated === undefined && !(init0.kind === "Binary" && init0.op === "??")) {
    const c = condValue(cx, s.init, env);
    init = { e: c.e, ty: c.ty, rep: c.rep };
    if (c.n.k !== "none") alias = c.n;
  } else {
    init = checkValue(cx, s.init, env, annotated);
  }
  if (b === undefined || b.k !== "var") return env;
  const sym = b.sym;
  sym.alias = alias;
  const lit = init.ty[0];
  sym.keyName = s.decl === "const" && init.ty.length === 1 && lit !== undefined && lit.k === "num" &&
      lit.lit !== undefined
    ? numberToString(lit.lit)
    : undefined;
  let declared: Type;
  if (annotated !== undefined) {
    declared = annotated;
    if (!assignable(init.ty, declared)) {
      report(
        cx,
        s.init.pos,
        "Type '" + typeToString(init.ty) + "' is not assignable to type '" + typeToString(declared) + "'." +
          invarianceNote(init.ty, declared),
      );
    }
  } else {
    declared = s.decl === "const" ? init.ty : widen(init.ty);
    if (s.decl === "let" && unparen(s.init).kind === "Ident" && typeEquals(init.ty, UNDEFINED)) {
      report(
        cx,
        s.init.pos,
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

interface LoopPass {
  cond: TExpr | undefined;
  body: TStmt[];
  update: TExpr | undefined;
  back: Env;
  exit: Env;
  breaks: Env[];
}

// One pass over a loop. `bind` is the variable of a for-of loop: the loop can end before any
// iteration, and every iteration assigns the next element to the variable.
function loopPass(
  cx: Cx,
  head: Env,
  cond: Expr | undefined,
  body: Stmt,
  update: Expr | undefined,
  bind: VarSym | undefined,
): LoopPass {
  const env = cloneEnv(head);
  let condE: TExpr | undefined = undefined;
  let t = env;
  let exit = deadEnv();
  if (bind !== undefined) {
    exit = cloneEnv(env);
    setVar(env, bind, bind.declared);
  }
  if (cond !== undefined) {
    const c = checkCond(cx, cond, env);
    requireBoolean(cx, c.ty, cond.pos);
    condE = c.e;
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
  bind: VarSym | undefined,
): { pass: LoopPass; after: Env } {
  let head = cloneEnv(entry);
  let iter = 0;
  while (iter < 100) {
    cx.dry += 1;
    const p = loopPass(cx, head, cond, body, update, bind);
    cx.dry -= 1;
    const next = joinEnvs([entry, p.back]);
    if (envEquals(next, head)) break;
    head = next;
    iter += 1;
  }
  const pass = loopPass(cx, head, cond, body, update, bind);
  return { pass: pass, after: joinEnvs([pass.exit].concat(pass.breaks)) };
}

export function checkStmt(cx: Cx, s: Stmt, env: Env, out: TStmt[]): Env {
  switch (s.kind) {
    case "VarDecl":
      return checkVarDecl(cx, s, env, out);
    case "FuncDecl":
      // Bodies are checked after all top-level statements
      return env;
    case "TypeDecl":
      // Resolved before the statements are checked (declareTypes)
      return env;
    case "ExprStmt": {
      const r = checkExpr(cx, s.expr, env, true);
      out.push({ k: "expr", e: r.e });
      return env;
    }
    case "If": {
      const c = checkCond(cx, s.cond, env);
      requireBoolean(cx, c.ty, s.cond.pos);
      const thenOut: TStmt[] = [];
      const envT = checkBody(cx, s.then, c.t, thenOut);
      const elseOut: TStmt[] = [];
      let envF = c.f;
      if (s.else !== undefined) envF = checkBody(cx, s.else, c.f, elseOut);
      out.push({ k: "if", cond: c.e, then: thenOut, els: elseOut });
      return joinEnvs([envT, envF]);
    }
    case "While": {
      const l = checkLoop(cx, env, s.cond, s.body, undefined, undefined);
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
          cur = checkVarDecl(cx, init, cur, initOut);
        } else {
          initOut.push({ k: "expr", e: checkExpr(cx, init, cur, true).e });
        }
      }
      const l = checkLoop(cx, cur, s.cond, s.body, s.update, undefined);
      popScope(cx, scope);
      out.push({ k: "for", init: initOut, cond: l.pass.cond, update: l.pass.update, body: l.pass.body });
      return l.after;
    }
    case "ForOf":
      return checkForOf(cx, s, env, out);
    case "Return": {
      let value: TExpr | undefined = undefined;
      if (cx.ret === undefined) {
        if (s.value !== undefined) {
          const r = checkExpr(cx, s.value, env, false);
          report(cx, s.value.pos, "Type '" + typeToString(r.ty) + "' is not assignable to type 'void'.");
        }
      } else if (s.value === undefined) {
        if (acceptsUndefined(cx.ret)) {
          value = { k: "undef" };
        } else {
          report(
            cx,
            s.pos,
            "A function whose declared type is '" + typeToString(cx.ret) + "' must return a value.",
          );
        }
      } else {
        const r = checkValue(cx, s.value, env, cx.ret);
        if (!assignable(r.ty, cx.ret)) {
          report(
            cx,
            s.value.pos,
            "Type '" + typeToString(r.ty) + "' is not assignable to type '" + typeToString(cx.ret) + "'." +
              invarianceNote(r.ty, cx.ret),
          );
        }
        value = coerceTo(r, cx.ret);
      }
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
    if (c.test === undefined) {
      hasDefault = true;
      // tsc's getSwitchClauseTypes gives never for the default clause
      types.push(NEVER);
      tests.push(undefined);
      continue;
    }
    // The case expressions have no side effects, so the environment does not change
    const r = checkExpr(cx, c.test, cloneEnv(env), false);
    if (hasSideEffect(r.e)) report(cx, c.test.pos, "case expressions with side effects are not supported");
    // tsc (checkSwitchStatement) compares literal types as they are and other types after widening
    const bothLiteral = discLiteral && isLiteralTypeTsc(r.ty);
    const caseT = bothLiteral ? r.ty : widen(r.ty);
    const discT = bothLiteral ? d.ty : widen(d.ty);
    if (!caseComparable(caseT, discT)) {
      report(
        cx,
        c.test.pos,
        "Type '" + typeToString(caseT) + "' is not comparable to type '" + typeToString(discT) + "'.",
      );
    } else if (hasMember(d.ty, "arr") && hasMember(r.ty, "arr")) {
      report(cx, c.test.pos, "comparing arrays is not supported");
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

function checkForOf(cx: Cx, s: Stmt & { kind: "ForOf" }, env: Env, out: TStmt[]): Env {
  // The iterated expression is evaluated in the scope of the loop variable, which is not yet
  // initialized there: `for (const x of x)` throws a ReferenceError
  const scope = withScope(cx);
  const sym = newVarSym(cx, s.name, s.decl === "const", false, s.namePos);
  scope.names.set(s.name, { k: "var", sym: sym });
  const iter = checkExpr(cx, s.iter, env, false);
  const elem = arrayElem(iter.ty);
  if (elem === undefined && !failed(iter)) {
    if (hasMember(iter.ty, "undef")) {
      report(cx, s.iter.pos, "Object is possibly 'undefined'.");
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
  sym.declared = elem === undefined ? NEVER : elem;
  sym.ready = true;
  const l = checkLoop(cx, env, undefined, s.body, undefined, sym);
  popScope(cx, scope);
  out.push({ k: "forof", sym: sym, iter: iter.e, body: l.pass.body });
  return l.after;
}
