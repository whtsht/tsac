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

export function tryBodies(s: TStmt & { k: "try" }): TStmt[][] {
  const out = [s.body];
  if (s.handler !== undefined) out.push(s.handler.body);
  if (s.finalizer !== undefined) out.push(s.finalizer);
  return out;
}

function addLValue(out: TExpr[], lv: LValue): void {
  if (lv.k === "prop") addExpr(out, lv.obj);
  if (lv.k === "elem") {
    addExpr(out, lv.arr);
    addExpr(out, lv.index);
  }
  if (lv.k === "arrlen") addExpr(out, lv.arr);
}

function addExpr(out: TExpr[], e: TExpr): void {
  out.push(e);
  switch (e.k) {
    case "num":
    case "bool":
    case "str":
    case "undef":
    case "null":
    case "var":
      return;
    case "assign":
    case "compound":
    case "append":
      addLValue(out, e.target);
      addExpr(out, e.value);
      return;
    case "update":
      addLValue(out, e.target);
      return;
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
    case "cast":
    case "tostr":
    case "strlen":
    case "arrlen":
      addExpr(out, e.e);
      return;
    case "arith":
    case "cmp":
    case "logical":
    case "coalesce":
    case "concat":
    case "and":
    case "or":
      addExpr(out, e.l);
      addExpr(out, e.r);
      return;
    case "seq":
      addExpr(out, e.first);
      addExpr(out, e.then);
      return;
    case "strfn":
    case "arrfn":
    case "mapfn":
    case "math":
    case "log":
    case "call":
    case "method":
    case "new":
      addExprs(out, e.args);
      return;
    case "arrlit":
      addExprs(out, e.elems);
      return;
    case "newarr":
      addExpr(out, e.len);
      return;
    case "index":
      addExpr(out, e.arr);
      addExpr(out, e.index);
      return;
    case "push":
      addExpr(out, e.arr);
      addExpr(out, e.value);
      return;
    case "objlit":
      for (const x of e.inits) addExpr(out, x.value);
      return;
    case "prop":
      addExpr(out, e.obj);
      return;
    case "cond":
      addExpr(out, e.cond);
      addExpr(out, e.then);
      addExpr(out, e.els);
      return;
    case "closure":
      addExprs(out, e.caps);
      addStmts(out, e.body);
      return;
    case "fcall":
      addExpr(out, e.f);
      addExprs(out, e.args);
      return;
    case "foreach":
      addExpr(out, e.arr);
      addExpr(out, e.f);
      return;
    case "inline":
      addExprs(out, e.args);
      addStmts(out, e.body);
      return;
  }
}
