import { LValue, TExpr, TProgram, TStmt } from "../tir.ts";

export function exprsOf(prog: TProgram): TExpr[] {
  const out: TExpr[] = [];
  for (const f of prog.funcs) addStmts(out, f.body);
  addStmts(out, prog.main);
  return out;
}

export function exprsOfStmts(body: TStmt[]): TExpr[] {
  const out: TExpr[] = [];
  addStmts(out, body);
  return out;
}

function addStmts(out: TExpr[], body: TStmt[]): void {
  for (const s of body) addStmt(out, s);
}

function addOptional(out: TExpr[], e: TExpr | undefined): void {
  if (e !== undefined) addExpr(out, e);
}

function addExprs(out: TExpr[], es: TExpr[]): void {
  for (const e of es) addExpr(out, e);
}

function addStmt(out: TExpr[], s: TStmt): void {
  switch (s.k) {
    case "decl":
      addOptional(out, s.init);
      return;
    case "expr":
      addExpr(out, s.e);
      return;
    case "if":
      addExpr(out, s.cond);
      addStmts(out, s.then);
      addStmts(out, s.els);
      return;
    case "while":
    case "dowhile":
      addExpr(out, s.cond);
      addStmts(out, s.body);
      return;
    case "for":
      addStmts(out, s.init);
      addOptional(out, s.cond);
      addOptional(out, s.update);
      addStmts(out, s.body);
      return;
    case "forof":
    case "mapforof":
      addExpr(out, s.iter);
      addStmts(out, s.body);
      return;
    case "throw":
      addOptional(out, s.message);
      return;
    case "throwval":
      addExpr(out, s.e);
      return;
    case "return":
      addOptional(out, s.e);
      return;
    case "break":
    case "continue":
      return;
    case "block":
      addStmts(out, s.body);
      return;
    case "try":
      for (const b of tryBodies(s)) addStmts(out, b);
      return;
    case "switch":
      addExpr(out, s.init);
      for (const t of s.tests) addOptional(out, t);
      for (const b of s.bodies) addStmts(out, b);
      return;
  }
}

export function childStmts(s: TStmt): TStmt[][] {
  switch (s.k) {
    case "if":
      return [s.then, s.els];
    case "while":
    case "dowhile":
    case "forof":
    case "mapforof":
    case "block":
      return [s.body];
    case "for":
      return [s.init, s.body];
    case "switch":
      return s.bodies;
    case "try":
      return tryBodies(s);
    default:
      return [];
  }
}

export function nestedStmts(body: TStmt[]): TStmt[] {
  const out: TStmt[] = [];
  for (const s of body) {
    out.push(s);
    for (const c of childStmts(s)) {
      for (const n of nestedStmts(c)) out.push(n);
    }
  }
  return out;
}

export function tryBodies(s: TStmt & { k: "try" }): TStmt[][] {
  const out = [s.body];
  if (s.handler !== undefined) out.push(s.handler.body);
  if (s.finalizer !== undefined) out.push(s.finalizer);
  return out;
}

export function lvalueExprs(lv: LValue): TExpr[] {
  if (lv.k === "prop") return [lv.obj];
  if (lv.k === "elem") return [lv.arr, lv.index];
  if (lv.k === "arrlen") return [lv.arr];
  return [];
}

export function childExprs(e: TExpr): TExpr[] {
  switch (e.k) {
    case "assign":
    case "compound":
    case "append":
      return lvalueExprs(e.target).concat([e.value]);
    case "update":
      return lvalueExprs(e.target);
    case "neg":
    case "bitnot":
    case "not":
    case "isundef":
    case "isnull":
    case "truthy":
    case "box":
    case "unbox":
    case "typeof":
    case "typeis":
    case "instanceof":
    case "isarray":
    case "cast":
    case "tostr":
    case "strlen":
    case "arrlen":
      return [e.e];
    case "arith":
    case "cmp":
    case "logical":
    case "coalesce":
    case "concat":
    case "and":
    case "or":
      return [e.l, e.r];
    case "seq":
      return [e.first, e.then];
    case "let":
      return [e.init, e.body];
    case "strfn":
    case "arrfn":
    case "mapfn":
    case "math":
    case "log":
    case "call":
    case "method":
    case "new":
    case "inline":
      return e.args;
    case "arrlit":
      return e.elems;
    case "newarr":
      return [e.len];
    case "index":
      return [e.arr, e.index];
    case "push":
      return [e.arr, e.value];
    case "objlit": {
      const out: TExpr[] = [];
      for (const x of e.inits) out.push(x.value);
      return out;
    }
    case "prop":
      return [e.obj];
    case "cond":
      return [e.cond, e.then, e.els];
    case "closure":
      return e.caps;
    case "fcall":
      return [e.f].concat(e.args);
    case "foreach":
      return [e.arr, e.f];
    case "num":
    case "bool":
    case "str":
    case "undef":
    case "null":
    case "var":
      return [];
  }
}

function addExpr(out: TExpr[], e: TExpr): void {
  out.push(e);
  addExprs(out, childExprs(e));
  if (e.k === "closure" || e.k === "inline") addStmts(out, e.body);
}
