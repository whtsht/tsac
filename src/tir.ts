import { Member, Narrowing, Type, TypeParamInfo } from "./types.ts";

export type FnMember = Member & { k: "fn" };

export type Rep =
  | "f64"
  | "bool"
  | "str"
  | "sym"
  | "arr"
  | "obj"
  | "map"
  | "fn"
  | "nstr"
  | "narr"
  | "nobj"
  | "nmap"
  | "nfn"
  | "val"
  | "nbool"
  | "nf64"
  | "void";

export interface Layout {
  id: string;
  fields: Field[];
  cls: ClassDesc | undefined;
}

export interface ClassDesc {
  name: string;
  base: ClassDesc | undefined;
  layout: Layout;
  vtable: FuncSym[];
  toString: FuncSym | undefined;
}

interface Field {
  name: string;
  rep: Rep;
}

export type LValue =
  | { k: "var"; sym: VarSym }
  | { k: "prop"; obj: TExpr; layout: Layout | undefined; name: string; rep: Rep }
  | { k: "elem"; elem: Rep; arr: TExpr; index: TExpr }
  | { k: "arrlen"; arr: TExpr };

export interface VarSym {
  id: number;
  name: string;
  declared: Type;
  isConst: boolean;
  isTopLevel: boolean;
  ready: boolean;
  cname: string;
  declPos: number;
  alias: Narrowing | undefined;
  keyName: string | undefined;
  global: boolean;
  cell: boolean;
  forHead: boolean;
  uninit: boolean;
}

// When rest is true, the last parameter is a rest parameter, which receives the arguments after the
// other parameters' in an array. overloads are the overload signatures of a method, which have no body.
export interface FuncSym {
  name: string;
  params: VarSym[];
  required: number;
  rest: boolean;
  overloads: FuncSym[];
  ret: Type | undefined;
  cname: string;
  vslot: { index: number; root: FuncSym } | undefined;
  env: VarSym[] | undefined;
  typeParams: TypeParamInfo[];
}

export type ArithOp = "+" | "-" | "*" | "/" | "%" | "&" | "|" | "^" | "<<" | ">>" | ">>>";
export type CmpOp = "<" | "<=" | ">" | ">=" | "===" | "!==";

export type TExpr =
  | { k: "num"; v: number }
  | { k: "bool"; v: boolean }
  | { k: "str"; v: string }
  | { k: "undef" }
  | { k: "null" }
  | { k: "var"; sym: VarSym }
  | { k: "assign"; target: LValue; value: TExpr }
  | { k: "compound"; target: LValue; op: ArithOp; value: TExpr }
  | { k: "append"; target: LValue; value: TExpr }
  | { k: "update"; target: LValue; op: "++" | "--"; prefix: boolean }
  | { k: "neg"; e: TExpr }
  | { k: "bitnot"; e: TExpr }
  | { k: "not"; e: TExpr }
  | { k: "arith"; op: ArithOp; l: TExpr; r: TExpr }
  | { k: "cmp"; op: CmpOp; l: TExpr; r: TExpr; rep: Rep }
  | { k: "isundef"; e: TExpr }
  | { k: "isnull"; e: TExpr }
  | { k: "truthy"; e: TExpr; kinds: string[] | undefined }
  | { k: "logical"; op: "&&" | "||"; l: TExpr; r: TExpr; rep: Rep; kinds: string[] | undefined }
  | { k: "seq"; first: TExpr; then: TExpr }
  | { k: "let"; sym: VarSym; init: TExpr; body: TExpr }
  | { k: "box"; e: TExpr }
  | { k: "unbox"; rep: Rep; e: TExpr }
  | { k: "coalesce"; l: TExpr; r: TExpr; rep: Rep }
  | { k: "typeof"; e: TExpr }
  | { k: "typeis"; e: TExpr; name: string }
  | { k: "instanceof"; e: TExpr; cls: ClassDesc }
  | { k: "isarray"; e: TExpr }
  | {
    k: "cast";
    e: TExpr;
    tags: number[];
    arrType: string | undefined;
    cls: ClassDesc | undefined;
    target: string;
  }
  | { k: "tostr"; e: TExpr }
  | { k: "concat"; l: TExpr; r: TExpr }
  | { k: "strlen"; e: TExpr }
  | { k: "strfn"; fn: StrFn; args: TExpr[] }
  | { k: "symfn"; fn: SymFn; args: TExpr[] }
  // tuple: the literal is a tuple whose elements have different types or that is readonly, which the run-time
  // check of 'as' does not accept as an array.
  | { k: "arrlit"; elem: Rep; elemType: string; tuple: boolean; elems: TExpr[] }
  | { k: "newarr"; elem: Rep; len: TExpr; elemType: string }
  | { k: "arrlen"; e: TExpr }
  | { k: "index"; elem: Rep; arr: TExpr; index: TExpr; checked: boolean }
  | { k: "push"; elem: Rep; arr: TExpr; value: TExpr }
  | { k: "arrfn"; fn: ArrFn; elem: Rep; args: TExpr[] }
  // A new array that holds copies of elements of args[0], tagged with its own element type elemType.
  | { k: "arrcopy"; fn: "concat" | "slice"; elemType: string; args: TExpr[] }
  | { k: "objlit"; layout: Layout; inits: { field: number; value: TExpr }[]; stack: boolean }
  | { k: "new"; layout: Layout; init: FuncSym | undefined; args: TExpr[]; stack: boolean }
  | { k: "prop"; obj: TExpr; layout: Layout | undefined; name: string; rep: Rep }
  | { k: "mapfn"; fn: MapFn; args: TExpr[]; stringKeys: boolean }
  | { k: "cond"; cond: TExpr; then: TExpr; els: TExpr; rep: Rep }
  | { k: "and"; l: TExpr; r: TExpr }
  | { k: "or"; l: TExpr; r: TExpr }
  | { k: "call"; fn: FuncSym; args: TExpr[] }
  | {
    k: "method";
    fn: FuncSym;
    args: TExpr[];
    cls: ClassDesc;
    possibleCallees: FuncSym[];
    direct: FuncSym | undefined;
  }
  | { k: "closure"; fn: FuncSym; caps: TExpr[]; body: TStmt[]; stack: boolean }
  | { k: "fcall"; f: TExpr; type: FnMember; args: TExpr[] }
  | { k: "foreach"; elem: Rep; arr: TExpr; f: TExpr; type: FnMember }
  | { k: "inline"; params: VarSym[]; args: TExpr[]; body: TStmt[]; rep: Rep }
  | { k: "log"; args: TExpr[] }
  | { k: "math"; fn: MathFn; args: TExpr[] };

export type MathFn = "floor" | "sqrt" | "abs" | "round" | "max" | "min" | "sin" | "cos";

export type StrFn =
  | "charCodeAt"
  | "charAt"
  | "element"
  | "slice"
  | "substring"
  | "startsWith"
  | "includes"
  | "indexOf"
  | "repeat"
  | "fromCharCode"
  | "join"
  | "parseInt"
  | "isNaN"
  | "encodeURI"
  | "encodeURIComponent"
  | "decodeURI"
  | "decodeURIComponent";

// These can throw a URIError.
function isUriFn(fn: StrFn): boolean {
  return fn === "encodeURI" || fn === "encodeURIComponent" || fn === "decodeURI" ||
    fn === "decodeURIComponent";
}

export function strFnRep(fn: StrFn): Rep {
  if (fn === "charCodeAt" || fn === "indexOf" || fn === "parseInt") return "f64";
  if (fn === "startsWith" || fn === "includes" || fn === "isNaN") return "bool";
  if (fn === "element") return "nstr";
  return "str";
}

// "anon" is Symbol(), "new" is Symbol(description), "for" is Symbol.for(key), and "description" is the property
// of that name.
export type SymFn = "anon" | "new" | "for" | "description";

export function symFnRep(fn: SymFn): Rep {
  return fn === "description" ? "nstr" : "sym";
}

export type ArrFn = "includes" | "pop" | "fill" | "fillholes" | "pushall";

export type MapFn =
  | "new"
  | "copy"
  | "get"
  | "set"
  | "has"
  | "delete"
  | "size"
  | "fromarr"
  | "fromstr"
  | "toarr";

export function mapFnRep(fn: MapFn): Rep {
  if (fn === "get") return "val";
  if (fn === "has" || fn === "delete") return "bool";
  if (fn === "size") return "f64";
  if (fn === "toarr") return "arr";
  return "map";
}

export type TStmt =
  | { k: "decl"; sym: VarSym; init: TExpr | undefined }
  | { k: "expr"; e: TExpr }
  | { k: "if"; cond: TExpr; then: TStmt[]; els: TStmt[] }
  | { k: "while"; cond: TExpr; body: TStmt[] }
  | { k: "dowhile"; body: TStmt[]; cond: TExpr }
  | { k: "for"; init: TStmt[]; cond: TExpr | undefined; update: TExpr | undefined; body: TStmt[] }
  | { k: "forof"; sym: VarSym; iter: TExpr; body: TStmt[] }
  | { k: "mapforof"; key: VarSym | undefined; value: VarSym | undefined; iter: TExpr; body: TStmt[] }
  | { k: "throwval"; e: TExpr }
  | { k: "return"; e: TExpr | undefined }
  | { k: "break" }
  | { k: "continue" }
  | { k: "block"; body: TStmt[] }
  | {
    k: "try";
    body: TStmt[];
    handler: { sym: VarSym | undefined; body: TStmt[] } | undefined;
    finalizer: TStmt[] | undefined;
  }
  | {
    k: "switch";
    sym: VarSym;
    init: TExpr;
    tests: (TExpr | undefined)[];
    bodies: TStmt[][];
    exhaustive: boolean;
  };

export type TIntrinsic =
  | { k: "runtime"; fn: string }
  | { k: "string"; value: string }
  | { k: "command"; layout: Layout };

export interface TFunc {
  sym: FuncSym;
  body: TStmt[];
  intrinsic: TIntrinsic | undefined;
}

export interface TProgram {
  funcs: TFunc[];
  main: TStmt[];
  globals: VarSym[];
  ranges: Map<string, IntRange>;
}

export interface IntRange {
  lo: number;
  hi: number;
}

function repOfMember(m: Member): Rep {
  if (m.k === "num") return "f64";
  if (m.k === "bool") return "bool";
  if (m.k === "str") return "str";
  if (m.k === "sym") return "sym";
  if (m.k === "arr") return "arr";
  if (m.k === "obj") return "obj";
  if (m.k === "map") return "map";
  if (m.k === "fn") return "fn";
  return "val";
}

export function lvalueRep(lv: LValue): Rep {
  if (lv.k === "var") return repOfType(lv.sym.declared);
  if (lv.k === "elem") return elemValueRep(lv.elem);
  if (lv.k === "arrlen") return "f64";
  return lv.rep;
}

export function repOfType(t: Type | undefined): Rep {
  if (t === undefined) return "void";
  let rep: Rep | undefined = undefined;
  let nullish = false;
  for (const m of t) {
    if (m.k === "undef" || m.k === "null") {
      nullish = true;
      continue;
    }
    const r = repOfMember(m);
    if (rep !== undefined && rep !== r) return "val";
    rep = r;
  }
  if (!nullish) return rep === undefined ? "f64" : rep;
  return rep === undefined ? "val" : orUndefinedRep(rep);
}

export function elemRepOfType(t: Type): Rep {
  const rep = repOfType(t);
  if (rep !== "val") return rep;
  let undef = false;
  let kind: string | undefined = undefined;
  for (const m of t) {
    if (m.k === "undef") {
      undef = true;
      continue;
    }
    if ((m.k !== "num" && m.k !== "bool") || (kind !== undefined && kind !== m.k)) return rep;
    kind = m.k;
  }
  if (!undef || kind === undefined) return rep;
  return kind === "num" ? "nf64" : "nbool";
}

export function elemValueRep(elem: Rep): Rep {
  return elem === "nbool" || elem === "nf64" ? "val" : elem;
}

export function truthyKinds(t: Type): string[] | undefined {
  const out: string[] = [];
  for (const m of t) {
    if (m.k === "unknown" || m.k === "param") return undefined;
    if (m.k !== "undef" && m.k !== "null" && !out.includes(m.k)) out.push(m.k);
  }
  return out;
}

export function orUndefinedRep(rep: Rep): Rep {
  if (rep === "str" || rep === "nstr") return "nstr";
  if (rep === "arr" || rep === "narr") return "narr";
  if (rep === "obj" || rep === "nobj") return "nobj";
  if (rep === "map" || rep === "nmap") return "nmap";
  if (rep === "fn" || rep === "nfn") return "nfn";
  return "val";
}

export function baseRep(rep: Rep): Rep {
  if (rep === "nstr") return "str";
  if (rep === "narr") return "arr";
  if (rep === "nobj") return "obj";
  if (rep === "nmap") return "map";
  if (rep === "nfn") return "fn";
  return rep;
}

export function isNullableRep(rep: Rep): boolean {
  return baseRep(rep) !== rep;
}

export function repOf(e: TExpr): Rep {
  switch (e.k) {
    case "num":
    case "neg":
    case "bitnot":
    case "arith":
    case "update":
    case "math":
    case "compound":
    case "strlen":
    case "arrlen":
    case "push":
      return "f64";
    case "arrlit":
    case "newarr":
      return "arr";
    case "objlit":
    case "new":
      return "obj";
    case "prop":
      return e.rep;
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
    case "isnull":
    case "truthy":
    case "typeis":
    case "instanceof":
    case "isarray":
    case "and":
    case "or":
      return "bool";
    case "undef":
    case "null":
    case "box":
      return "val";
    case "unbox":
    case "coalesce":
    case "logical":
    case "cond":
    case "inline":
      return e.rep;
    case "cast":
      return repOf(e.e);
    case "seq":
      return repOf(e.then);
    case "let":
      return repOf(e.body);
    case "index":
      return e.checked ? elemValueRep(e.elem) : orUndefinedRep(e.elem);
    case "strfn":
      return strFnRep(e.fn);
    case "symfn":
      return symFnRep(e.fn);
    case "mapfn":
      return mapFnRep(e.fn);
    case "arrfn":
      return e.fn === "pop"
        ? orUndefinedRep(e.elem)
        : e.fn === "includes"
        ? "bool"
        : e.fn === "pushall"
        ? "f64"
        : "arr";
    case "arrcopy":
      return "arr";
    case "var":
      return repOfType(e.sym.declared);
    case "assign":
      return lvalueRep(e.target);
    case "call":
    case "method":
      return repOfType(e.fn.ret);
    case "closure":
      return "fn";
    case "fcall":
      return repOfType(e.type.ret);
    case "log":
    case "foreach":
      return "void";
  }
}

function anySideEffect(es: TExpr[]): boolean {
  for (const e of es) {
    if (hasSideEffect(e)) return true;
  }
  return false;
}

export function hasSideEffect(e: TExpr): boolean {
  switch (e.k) {
    case "num":
    case "bool":
    case "str":
    case "undef":
    case "null":
    case "var":
    case "closure":
      return false;
    case "assign":
    case "compound":
    case "update":
    case "call":
    case "method":
    case "fcall":
    case "foreach":
    case "inline":
    case "log":
    case "append":
    case "concat":
    case "push":
    case "cast":
    case "newarr":
      return true;
    case "tostr":
      return repOf(e.e) === "obj" || hasSideEffect(e.e);
    case "neg":
    case "bitnot":
    case "not":
    case "strlen":
    case "arrlen":
    case "isundef":
    case "isnull":
    case "truthy":
    case "box":
    case "unbox":
    case "typeof":
    case "typeis":
    case "instanceof":
    case "isarray":
      return hasSideEffect(e.e);
    case "coalesce":
    case "logical":
    case "arith":
    case "cmp":
    case "and":
    case "or":
      return hasSideEffect(e.l) || hasSideEffect(e.r);
    case "seq":
      return hasSideEffect(e.first) || hasSideEffect(e.then);
    case "let":
      return hasSideEffect(e.init) || hasSideEffect(e.body);
    case "cond":
      return hasSideEffect(e.cond) || hasSideEffect(e.then) || hasSideEffect(e.els);
    case "arrlit":
      return anySideEffect(e.elems);
    case "objlit":
      for (const x of e.inits) {
        if (hasSideEffect(x.value)) return true;
      }
      return false;
    case "new":
      return e.init !== undefined || anySideEffect(e.args);
    case "prop":
      return hasSideEffect(e.obj);
    case "symfn":
      return e.fn !== "description" || anySideEffect(e.args);
    case "strfn":
      return e.fn === "repeat" || e.fn === "join" || isUriFn(e.fn) || anySideEffect(e.args);
    case "mapfn":
      return e.fn === "set" || e.fn === "delete" || anySideEffect(e.args);
    case "arrfn":
      return e.fn === "pop" || e.fn === "pushall" || e.fn === "fill" || anySideEffect(e.args);
    case "arrcopy":
      return e.fn === "concat" || anySideEffect(e.args);
    case "index":
      return hasSideEffect(e.arr) || hasSideEffect(e.index);
    case "math":
      return anySideEffect(e.args);
  }
}
