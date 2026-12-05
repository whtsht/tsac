// Typed intermediate representation produced by the checker and consumed by the C emitter.
// Every implicit conversion is explicit in this tree, so the emitter does not consult types.

import { Member, Narrowing, Type } from "./types.ts";

// C representation of a value. "str" is a pointer to an immutable UTF-16 string (TsString *).
// "arr" is a pointer to a mutable array (TsArray *) whose elements are stored unboxed in the
// representation of the element type. "val" is a tagged value (TsValue), used for types whose
// members have different representations, such as `number | undefined`.
export type Rep = "f64" | "bool" | "str" | "arr" | "val" | "void";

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
  // For a `const` whose initializer has a number literal type: the literal as a property name. tsc
  // (getAccessedPropertyName) identifies `a[x]` with `a[0]` when x is such a constant with value 0.
  keyName: string | undefined;
  // Whether keyName is the constant's value: true when the initializer is a numeric literal
  keyTrusted: boolean;
  // A top-level const read by a function (see TProgram.globals)
  global: boolean;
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
  | { k: "undef" }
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
  // Operands have the same representation (f64, bool, str or val); val operands are compared
  // with strict equality only
  | { k: "cmp"; op: CmpOp; l: TExpr; r: TExpr; rep: Rep }
  // e === undefined
  | { k: "isundef"; e: TExpr }
  // Conversion to a tagged value
  | { k: "box"; e: TExpr }
  // Payload of a tagged value; the static type guarantees that the tag matches rep
  | { k: "unbox"; rep: Rep; e: TExpr }
  // l ?? r where l is a tagged value: r (already in representation rep) is evaluated only when l
  // is undefined; otherwise the result is l converted to rep
  | { k: "coalesce"; l: TExpr; r: TExpr; rep: Rep }
  | { k: "typeof"; e: TExpr }
  // typeof e === name
  | { k: "typeis"; e: TExpr; name: string }
  // Run-time check of `e as T`: e (a tagged value or an array) must have one of the tags in `tags`
  // and, when arrType is given, be an array with that element type. Otherwise a TypeError is thrown.
  // The result is e unchanged.
  | { k: "cast"; e: TExpr; tags: number[]; arrType: string | undefined; target: string }
  // Conversion of a number, boolean or tagged value to a string (ToString)
  | { k: "tostr"; e: TExpr }
  // String concatenation; both operands are strings
  | { k: "concat"; l: TExpr; r: TExpr }
  | { k: "strlen"; e: TExpr }
  | { k: "charcode"; s: TExpr; index: TExpr }
  // Array literal; elements are evaluated in order. elem is the representation of the element type;
  // elemType is the element type as text, kept in the array for the checks of `as`
  | { k: "arrlit"; elem: Rep; elemType: string; elems: TExpr[] }
  | { k: "arrlen"; e: TExpr }
  // arr[index]; arr is evaluated before index. elem is the representation of the element type.
  // Unchecked (checked false): the result is a tagged value, undefined when arr has no element at
  // index. Checked: the checker has proven that the element exists; the result has representation
  // elem.
  | { k: "index"; elem: Rep; arr: TExpr; index: TExpr; checked: boolean }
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
  // Top-level variables read by functions; they are C globals, and their declarations in main
  // assign them
  globals: VarSym[];
}

function repOfMember(m: Member): Rep {
  if (m.k === "num") return "f64";
  if (m.k === "bool") return "bool";
  if (m.k === "str") return "str";
  if (m.k === "arr") return "arr";
  return "val";
}

// A union of arrays with different element types is still an array pointer. The representation of
// `never` is irrelevant because no value has that type.
export function repOfType(t: Type | undefined): Rep {
  if (t === undefined) return "void";
  let rep: Rep | undefined = undefined;
  for (const m of t) {
    const r = repOfMember(m);
    if (rep !== undefined && rep !== r) return "val";
    rep = r;
  }
  return rep === undefined ? "f64" : rep;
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
    case "typeof":
      return "str";
    case "bool":
    case "not":
    case "cmp":
    case "isundef":
    case "typeis":
    case "and":
    case "or":
      return "bool";
    case "undef":
    case "box":
      return "val";
    case "unbox":
    case "coalesce":
      return e.rep;
    case "cast":
      return repOf(e.e);
    case "index":
      return e.checked ? e.elem : "val";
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
    case "undef":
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
    case "cast":
      return true;
    case "neg":
    case "not":
    case "tostr":
    case "strlen":
    case "arrlen":
    case "isundef":
    case "box":
    case "unbox":
    case "typeof":
    case "typeis":
      return hasSideEffect(e.e);
    case "coalesce":
      return hasSideEffect(e.l) || hasSideEffect(e.r);
    case "arrlit":
      return e.elems.some(hasSideEffect);
    case "charcode":
      return hasSideEffect(e.s) || hasSideEffect(e.index);
    case "index":
      return hasSideEffect(e.arr) || hasSideEffect(e.index);
    case "arith":
    case "cmp":
    case "and":
    case "or":
      return hasSideEffect(e.l) || hasSideEffect(e.r);
    case "math":
      return hasSideEffect(e.arg);
  }
}
