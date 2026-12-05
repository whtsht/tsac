// Typed intermediate representation produced by the checker and consumed by the C emitter.
// Every implicit conversion is explicit in this tree, so the emitter does not consult types.

import { Narrowing, Type } from "./types.ts";

// C representation of a value. "str" is a pointer to an immutable UTF-16 string (TsString *).
// "arr" is a pointer to a mutable array (TsArray *) whose elements are stored unboxed in the
// representation of the element type.
export type Rep = "f64" | "bool" | "str" | "arr" | "void";

export interface VarSym {
  id: number;
  name: string;
  // Declared type (annotation, or the widened type of the initializer for `let`)
  declared: Type;
  isConst: boolean;
  // Top-level variables cannot be referenced from functions yet
  isTopLevel: boolean;
  // False until the declaration has been checked (detects use before declaration)
  ready: boolean;
  cname: string;
  // Source position of the declaration; identifies the variable across checker passes
  declPos: number;
  // For a `const` without a type annotation: the narrowing performed by its initializer
  alias: Narrowing | undefined;
}

export interface FuncSym {
  name: string;
  params: VarSym[];
  // undefined means `void`
  ret: Type | undefined;
  cname: string;
}

export type ArithOp = "+" | "-" | "*" | "/" | "%";
export type CmpOp = "<" | "<=" | ">" | ">=" | "===" | "!==";

export type TExpr =
  | { k: "num"; v: number }
  | { k: "bool"; v: boolean }
  | { k: "str"; v: string }
  | { k: "var"; sym: VarSym }
  | { k: "assign"; sym: VarSym; value: TExpr }
  // Compound assignment `x op= value`: x is read before value is evaluated
  | { k: "compound"; sym: VarSym; op: ArithOp; value: TExpr }
  // String compound assignment `x += value`: value is already converted to a string
  | { k: "append"; sym: VarSym; value: TExpr }
  | { k: "update"; sym: VarSym; op: "++" | "--"; prefix: boolean }
  | { k: "neg"; e: TExpr }
  | { k: "not"; e: TExpr }
  | { k: "arith"; op: ArithOp; l: TExpr; r: TExpr }
  // Operands have the same representation (f64, bool or str)
  | { k: "cmp"; op: CmpOp; l: TExpr; r: TExpr; rep: Rep }
  // Conversion of a number or boolean to a string (ToString)
  | { k: "tostr"; e: TExpr }
  // String concatenation; both operands are strings
  | { k: "concat"; l: TExpr; r: TExpr }
  | { k: "strlen"; e: TExpr }
  | { k: "charcode"; s: TExpr; index: TExpr }
  // Array literal; elements are evaluated in order. elem is the representation of the element type.
  | { k: "arrlit"; elem: Rep; elems: TExpr[] }
  | { k: "arrlen"; e: TExpr }
  // Array.prototype.push with one argument; the result is the new length
  | { k: "push"; elem: Rep; arr: TExpr; value: TExpr }
  | { k: "and"; l: TExpr; r: TExpr }
  | { k: "or"; l: TExpr; r: TExpr }
  | { k: "call"; fn: FuncSym; args: TExpr[] }
  | { k: "log"; args: TExpr[] }
  | { k: "math"; fn: "floor" | "sqrt"; arg: TExpr };

export type TStmt =
  | { k: "decl"; sym: VarSym; init: TExpr }
  | { k: "expr"; e: TExpr }
  | { k: "if"; cond: TExpr; then: TStmt[]; els: TStmt[] }
  | { k: "while"; cond: TExpr; body: TStmt[] }
  | { k: "for"; init: TStmt[]; cond: TExpr | undefined; update: TExpr | undefined; body: TStmt[] }
  // for (const x of iter): iter is an array expression, evaluated once; the length is read again
  // before every iteration, so elements pushed by the body are visited
  | { k: "forof"; sym: VarSym; iter: TExpr; body: TStmt[] }
  | { k: "return"; e: TExpr | undefined }
  | { k: "break" }
  | { k: "continue" }
  | { k: "block"; body: TStmt[] };

export interface TFunc {
  sym: FuncSym;
  body: TStmt[];
}

export interface TProgram {
  funcs: TFunc[];
  main: TStmt[];
}

export function repOfType(t: Type | undefined): Rep {
  if (t === undefined) return "void";
  for (const m of t) {
    if (m.k === "bool") return "bool";
    if (m.k === "str") return "str";
    if (m.k === "arr") return "arr";
  }
  return "f64";
}

export function repOf(e: TExpr): Rep {
  switch (e.k) {
    case "num":
    case "neg":
    case "arith":
    case "update":
    case "math":
    case "compound":
    case "strlen":
    case "charcode":
    case "arrlen":
    case "push":
      return "f64";
    case "arrlit":
      return "arr";
    case "str":
    case "tostr":
    case "concat":
    case "append":
      return "str";
    case "bool":
    case "not":
    case "cmp":
    case "and":
    case "or":
      return "bool";
    case "var":
    case "assign":
      return repOfType(e.sym.declared);
    case "call":
      return repOfType(e.fn.ret);
    case "log":
      return "void";
  }
}

// Whether evaluating the expression can have an observable effect (output, assignment, mutation of an
// array, or an exception: a concatenation throws a RangeError when the result exceeds the maximum
// string length, and push throws one when the array reaches the maximum length).
// Creating an array is not an effect by itself: a new array cannot be observed by other operands.
// The emitter uses this to keep JavaScript's left-to-right evaluation order in C.
export function hasSideEffect(e: TExpr): boolean {
  switch (e.k) {
    case "num":
    case "bool":
    case "str":
    case "var":
      return false;
    case "assign":
    case "compound":
    case "append":
    case "concat":
    case "update":
    case "call":
    case "log":
    case "push":
      return true;
    case "neg":
    case "not":
    case "tostr":
    case "strlen":
    case "arrlen":
      return hasSideEffect(e.e);
    case "arrlit":
      return e.elems.some(hasSideEffect);
    case "charcode":
      return hasSideEffect(e.s) || hasSideEffect(e.index);
    case "arith":
    case "cmp":
    case "and":
    case "or":
      return hasSideEffect(e.l) || hasSideEffect(e.r);
    case "math":
      return hasSideEffect(e.arg);
  }
}
