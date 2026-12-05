// Type checker. Resolves names, checks types and produces the typed IR. This module checks the program
// and its functions; the modules in src/checker/ check declarations, statements and expressions.
//
// Narrowing is flow-sensitive, as in tsc: an environment maps each variable to its narrowed type at
// the current program point. Conditions produce one environment for the true branch and one for the
// false branch; branches are joined by union; loops are iterated until the loop-head environment
// stops changing. tsac tracks literal types so that it rejects comparisons tsc rejects (TS2367).
// Iterations used to compute a loop fixed point run in "dry" mode: their diagnostics are discarded
// and only the final pass reports errors and produces IR.
//
// Besides variables, tsc narrows property references such as `a.length` and `o.p`. An assignment to
// `a` discards that narrowing, but a call such as `a.push(1)` does not, although it changes the
// length. tsac reproduces this so that it rejects the comparisons tsc rejects, and keeps a second set
// of narrowings that describe the values (Env.sound). A read is accepted only where tsc's narrowed
// type contains every value of the sound type, so the type of every accepted expression contains its
// value. This includes literal types: a discriminant's literal selects an object's member, and an
// exhaustive switch makes the code after it unreachable.
//
// tsc also narrows through a `const` whose initializer is a condition (`const c = x === 1; if (c)`
// narrows x), but only references it considers constant: `const` variables, and parameters and `let`
// variables that are never assigned. Whether a variable is assigned anywhere is known only after the
// whole program is seen, so the checker runs twice: the first pass collects assigned variables.

import { FuncDecl, Stmt } from "./ast.ts";
import { Diag } from "./diag.ts";
import { TFunc, TProgram, TStmt, VarSym } from "./tir.ts";
import { Type, typeEquals, UNDEFINED } from "./types.ts";
import { acceptsUndefined } from "./checker/call.ts";
import { Cx, report, Scope, TopCall } from "./checker/context.ts";
import { newEnv } from "./checker/env.ts";
import { newVarSym, predeclare } from "./checker/names.ts";
import { declareTypes, resolveType } from "./checker/resolve.ts";
import { checkStmt } from "./checker/stmt.ts";

function declareFunction(cx: Cx, top: Scope, f: FuncDecl): void {
  if (top.names.has(f.name)) {
    report(cx, f.pos, "Duplicate identifier '" + f.name + "'.");
    return;
  }
  const params: VarSym[] = [];
  const seen: string[] = [];
  for (const p of f.params) {
    if (seen.includes(p.name)) report(cx, p.pos, "Duplicate identifier '" + p.name + "'.");
    seen.push(p.name);
    const sym = newVarSym(cx, p.name, false, false, p.pos);
    sym.declared = resolveType(cx, p.type);
    sym.ready = true;
    params.push(sym);
  }
  let ret: Type | undefined = undefined;
  if (!(f.ret.kind === "TPrim" && f.ret.name === "void")) ret = resolveType(cx, f.ret);
  top.names.set(f.name, { k: "func", fn: { name: f.name, params: params, ret: ret, cname: "f_" + f.name } });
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

function checkFunctionBody(cx: Cx, top: Scope, f: FuncDecl): TFunc | undefined {
  const b = top.names.get(f.name);
  if (b === undefined || b.k !== "func") return undefined;
  const fn = b.fn;
  const scope: Scope = { names: new Map(), parent: top };
  for (const p of fn.params) scope.names.set(p.name, { k: "var", sym: p });
  cx.scope = scope;
  cx.func = f.name;
  cx.ret = fn.ret;
  predeclare(cx, scope, f.body, false);
  const body: TStmt[] = [];
  let env = newEnv();
  for (const s of f.body) env = checkStmt(cx, s, env, body);
  // tsc (checkAllCodePathsInNonVoidFunctionReturnOrThrow): a function returning exactly undefined
  // needs no return statement; otherwise one without any return statement must not reach its end,
  // and one with return statements may reach its end if its return type accepts undefined
  if (!env.dead && fn.ret !== undefined) {
    const explicit = hasReturn(f.body);
    if (typeEquals(fn.ret, UNDEFINED) || (explicit && acceptsUndefined(fn.ret))) {
      body.push({ k: "return", e: { k: "undef" } });
    } else if (!explicit) {
      report(
        cx,
        f.pos,
        "A function whose declared type is neither 'undefined', 'void', nor 'any' must return a value.",
      );
    } else {
      report(
        cx,
        f.pos,
        "Function lacks ending return statement and return type does not include 'undefined'.",
      );
    }
  }
  cx.scope = top;
  cx.func = undefined;
  cx.ret = undefined;
  return { sym: fn, body: body };
}

export function check(stmts: Stmt[], diags: Diag[]): TProgram {
  // The first pass only collects the assigned variables; its diagnostics and IR are discarded
  const assigned = new Map<string, boolean>();
  checkProgram(stmts, [], assigned, 1);
  return checkProgram(stmts, diags, assigned, 0);
}

function checkProgram(stmts: Stmt[], diags: Diag[], assigned: Map<string, boolean>, dry: number): TProgram {
  const top: Scope = { names: new Map(), parent: undefined };
  const cx: Cx = {
    diags: diags,
    dry: dry,
    scope: top,
    loops: [],
    func: undefined,
    topOrder: new Map(),
    topDone: 0,
    reads: new Map(),
    calls: new Map(),
    topCalls: [],
    ret: undefined,
    nextId: 0,
    assigned: assigned,
    types: new Map(),
    pending: [],
    nextObjId: 0,
    arrayDepth: 0,
    invalidations: 0,
  };
  declareTypes(cx, stmts);
  for (const s of stmts) {
    if (s.kind === "FuncDecl") declareFunction(cx, top, s);
  }
  predeclare(cx, top, stmts, true);
  const main: TStmt[] = [];
  let env = newEnv();
  for (const s of stmts) env = checkStmt(cx, s, env, main);
  const funcs: TFunc[] = [];
  for (const s of stmts) {
    if (s.kind !== "FuncDecl") continue;
    const f = checkFunctionBody(cx, top, s);
    if (f !== undefined) funcs.push(f);
  }
  checkTopLevelCalls(cx);
  const globals: VarSym[] = [];
  for (const b of top.names.values()) {
    if (b.k === "var" && b.sym.global) globals.push(b.sym);
  }
  return { funcs: funcs, main: main, globals: globals };
}

// tsc does not report a call from the top-level code to a function that reads a top-level const
// whose declaration has not run yet; JavaScript then throws a ReferenceError (TDZ). tsac rejects
// the call instead: every top-level variable that the callee reads, directly or through the
// functions it calls, must be declared before the call. Top-level declarations are not inside
// loops or conditions, so a call after a declaration in the source runs after it.
function checkTopLevelCalls(cx: Cx): void {
  const reported = new Map<number, boolean>();
  for (const c of cx.topCalls) {
    if (reported.has(c.pos)) continue;
    const v = readBeforeDeclaration(cx, c);
    if (v === undefined) continue;
    reported.set(c.pos, true);
    report(
      cx,
      c.pos,
      "'" + c.callee + "' can read '" + v.name + "' before its declaration has run (JavaScript throws a " +
        "ReferenceError); tsac requires the declaration to come before the call",
    );
  }
}

function readBeforeDeclaration(cx: Cx, c: TopCall): VarSym | undefined {
  const seen = new Map<string, boolean>();
  seen.set(c.callee, true);
  const work = [c.callee];
  for (let i = 0; i < work.length; i++) {
    const f = work[i];
    if (f === undefined) break;
    for (const v of cx.reads.get(f) ?? []) {
      const order = cx.topOrder.get(v.id);
      if (order !== undefined && order >= c.done) return v;
    }
    for (const g of cx.calls.get(f) ?? []) {
      if (seen.has(g)) continue;
      seen.set(g, true);
      work.push(g);
    }
  }
  return undefined;
}
