// Typed intermediate representation produced by the checker and consumed by the C emitter.
// Every implicit conversion is explicit in this tree. The emitter consults types only to derive the
// representations of variables and return values.

import { Member, Narrowing, Type, TypeParamInfo } from "./types.ts";

export type FnMember = Member & { k: "fn" };

// C representation of a value. "str" is a pointer to an immutable UTF-16 string (TsString *).
// "arr" is a pointer to a mutable array (TsArray *) whose elements are stored unboxed in the
// representation of the element type. "val" is a tagged value (TsValue), used for types whose
// members have different representations, such as `number | undefined`. "obj" is a pointer to an
// object (TsObject *), whose properties are stored unboxed in the representation of their types.
// "map" is a pointer to a map (TsMap *), whose values are stored as tagged values. "fn" is a pointer to a
// function value (TsFunc *). "nstr", "narr", "nobj", "nmap" and "nfn" are the representations of a
// type whose members other than undefined and null all have representation "str", "arr", "obj", "map"
// or "fn", together with undefined or null or both: the same pointer, with undefined as NULL and null
// as TSAC_NULL_PTR (address 1), so that one comparison tells whether the value is a pointer. Undefined
// is NULL because memory that the garbage collector allocates is zeroed, and a property that the
// constructor does not assign must read as undefined. "nbool" and "nf64" are only representations of
// array elements (see elemRepOfType).
export type Rep =
  | "f64"
  | "bool"
  | "str"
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

// Storage layout of objects: the properties in storage order with their representations. Every
// object starts with a pointer to the shape of its layout. Objects with equal layouts (equal id)
// share one shape, whatever their types. The instances of a class have a layout of their own, whose
// cls is the class; it is undefined for other layouts.
export interface Layout {
  id: string;
  fields: Field[];
  cls: ClassDesc | undefined;
}

// A class at run time. The layout of a derived class starts with the fields of the layout of its base
// class, in the same order. vtable lists, for each slot, the method that the instances of the class
// run for it: the slots of the base class come first, with the methods that override theirs, and then
// the slots of the methods that the class adds.
export interface ClassDesc {
  name: string;
  base: ClassDesc | undefined;
  layout: Layout;
  vtable: FuncSym[];
  // The toString method that the instances run when they are converted to a string; undefined for
  // Object.prototype.toString, which gives "[object Object]"
  toString: FuncSym | undefined;
  // The other classes whose instances a value of this class's instance type can hold, through base
  // classes and covariant instances of generic classes (see src/checker/variance.ts). An instance of a
  // covariant instance keeps the vtable of its own class, which is not derived from this one.
  covariantSources: ClassDesc[];
}

interface Field {
  name: string;
  rep: Rep;
}

// The location written by an assignment. A property is accessed through `layout`, the layout of the
// object's static type: the access is direct when the object has this layout, and otherwise looks
// the property up in the object's shape. When the static type is a union of object types, layout is
// undefined and the property is always looked up. rep is the representation of the property.
export type LValue =
  | { k: "var"; sym: VarSym }
  | { k: "prop"; obj: TExpr; layout: Layout | undefined; name: string; rep: Rep }
  // An element of an array whose element type includes undefined, so that the representation elem of the
  // elements is "val", "nbool", "nf64" or a nullable pointer representation. The assigned value has
  // representation elemValueRep(elem). The array and the index are evaluated before the value.
  | { k: "elem"; elem: Rep; arr: TExpr; index: TExpr }
  // The length of an array whose element type includes undefined
  | { k: "arrlen"; arr: TExpr };

export interface VarSym {
  id: number;
  name: string;
  // Declared type (annotation, or the widened type of the initializer for `let`)
  declared: Type;
  isConst: boolean;
  // Functions can read top-level const variables but cannot reference top-level let variables yet.
  // Arrow functions in the top-level code can also read top-level let variables that are never assigned
  // after their declaration.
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
  // A top-level variable that a function or an arrow function references (see TProgram.globals)
  global: boolean;
  // A variable that is assigned after its declaration and that an arrow function captures. It is stored
  // in a heap cell, which the function that declares it and the function values read and write; the cell
  // is allocated each time the declaration runs, as JavaScript creates a new binding each time.
  cell: boolean;
  // A `let` variable declared in the head of a `for` statement. JavaScript gives each iteration a copy of
  // it, which tsac does not create yet.
  forHead: boolean;
  // A `let` variable declared without an initializer whose type does not include undefined. It may be read
  // only where it is definitely assigned (see assignedKey).
  uninit: boolean;
}

export interface FuncSym {
  name: string;
  params: VarSym[];
  // The number of parameters that are not optional; the optional ones follow them
  required: number;
  // undefined means `void`
  ret: Type | undefined;
  cname: string;
  // For a method: its slot in the vtables of the classes. root is the method that added the slot. Every
  // method of the slot takes the C parameters of root; a method that declares fewer parameters than
  // root ignores the others.
  vslot: { index: number; root: FuncSym } | undefined;
  // For the function of an arrow function: the variables of its body that hold the captured values.
  // The values are stored after the function pointer in the function value, which the C function takes
  // as its first parameter, and are copied into these variables when the function starts. A cell
  // variable is listed itself, and the function value holds its cell.
  env: VarSym[] | undefined;
  // The type parameters of a generic function; empty for other functions
  typeParams: TypeParamInfo[];
}

// The bitwise operators convert their operands to 32-bit integers with ToInt32. The shift count and
// the left operand of >>> are converted with ToUint32.
export type ArithOp = "+" | "-" | "*" | "/" | "%" | "&" | "|" | "^" | "<<" | ">>" | ">>>";
export type CmpOp = "<" | "<=" | ">" | ">=" | "===" | "!==";

export type TExpr =
  | { k: "num"; v: number }
  | { k: "bool"; v: boolean }
  | { k: "str"; v: string }
  | { k: "undef" }
  | { k: "null" }
  | { k: "var"; sym: VarSym }
  // For a property target, the object is evaluated before the value
  | { k: "assign"; target: LValue; value: TExpr }
  // Compound assignment `x op= value`: x is read before value is evaluated
  | { k: "compound"; target: LValue; op: ArithOp; value: TExpr }
  // String compound assignment `x += value`: value is already converted to a string
  | { k: "append"; target: LValue; value: TExpr }
  | { k: "update"; target: LValue; op: "++" | "--"; prefix: boolean }
  | { k: "neg"; e: TExpr }
  | { k: "bitnot"; e: TExpr }
  | { k: "not"; e: TExpr }
  | { k: "arith"; op: ArithOp; l: TExpr; r: TExpr }
  // Operands have the same representation, or one is a pointer and the other a nullable pointer of the
  // same kind, whose representation rep is. val operands are compared with strict equality only, and
  // pointers other than strings are compared by reference.
  | { k: "cmp"; op: CmpOp; l: TExpr; r: TExpr; rep: Rep }
  // e === undefined
  | { k: "isundef"; e: TExpr }
  | { k: "isnull"; e: TExpr }
  // ToBoolean of a value that is not a boolean; kinds limits the tags of a tagged value (see truthyKinds)
  | { k: "truthy"; e: TExpr; kinds: string[] | undefined }
  // `l && r` or `l || r` whose operands are not both booleans: l and r are converted to rep, and the
  // value is l or r according to the ToBoolean of l, whose tags kinds limits (see truthyKinds)
  | { k: "logical"; op: "&&" | "||"; l: TExpr; r: TExpr; rep: Rep; kinds: string[] | undefined }
  // Evaluates first for its side effects, then gives the value of then
  | { k: "seq"; first: TExpr; then: TExpr }
  // Conversion to a tagged value
  | { k: "box"; e: TExpr }
  // Conversion of a tagged value or a nullable pointer to rep; the static type guarantees that the
  // value has a representation in rep: for a tagged value, that the tag matches rep, and for a
  // nullable pointer converted to its pointer representation, that it is not undefined or null
  | { k: "unbox"; rep: Rep; e: TExpr }
  // l ?? r where l is a tagged value or a nullable pointer: r (already in representation rep) is
  // evaluated only when l is undefined or null; otherwise the result is l converted to rep
  | { k: "coalesce"; l: TExpr; r: TExpr; rep: Rep }
  | { k: "typeof"; e: TExpr }
  // typeof e === name
  | { k: "typeis"; e: TExpr; name: string }
  // Run-time check of `e as T`: e (a tagged value, a nullable pointer, an array or an object) must have
  // one of the tags in
  // `tags`, when arrType is given, an array must have that element type, and when cls is given, an
  // object must be an instance of cls or of a class derived from it. Otherwise a TypeError is thrown.
  // The result is e unchanged.
  | {
    k: "cast";
    e: TExpr;
    tags: number[];
    arrType: string | undefined;
    cls: ClassDesc | undefined;
    target: string;
  }
  // Conversion of a number, boolean or tagged value to a string (ToString)
  | { k: "tostr"; e: TExpr }
  // String concatenation; both operands are strings
  | { k: "concat"; l: TExpr; r: TExpr }
  | { k: "strlen"; e: TExpr }
  // Call of a runtime function on strings; args are evaluated in order (see StrFn)
  | { k: "strfn"; fn: StrFn; args: TExpr[] }
  // Array literal; elements are evaluated in order. elem is the representation of the elements, and the
  // element expressions have representation elemValueRep(elem); elemType is the element type as text, kept in the array for the checks of `as`
  | { k: "arrlit"; elem: Rep; elemType: string; elems: TExpr[] }
  // new Array(len) for an element type that includes undefined: len holes. elem is the representation of
  // the elements, "val", "nbool", "nf64" or a nullable pointer representation.
  | { k: "newarr"; elem: Rep; len: TExpr; elemType: string }
  | { k: "arrlen"; e: TExpr }
  // arr[index]; arr is evaluated before index. elem is the representation of the elements.
  // Unchecked (checked false): the result has representation orUndefinedRep(elem) and is undefined when
  // arr has no element at index. Checked: the checker has proven that the element exists; the result has
  // representation elemValueRep(elem).
  | { k: "index"; elem: Rep; arr: TExpr; index: TExpr; checked: boolean }
  // Array.prototype.push with one argument, whose value has representation elemValueRep(elem); the
  // result is the new length
  | { k: "push"; elem: Rep; arr: TExpr; value: TExpr }
  // Call of an Array.prototype method (see ArrFn); args are evaluated in order. elem is the
  // representation of the element type.
  | { k: "arrfn"; fn: ArrFn; elem: Rep; args: TExpr[] }
  // Object literal: the values are evaluated in source order and stored into the fields of layout
  // with the given positions. For objlit, new and closure, stack is set by the optimizer (see
  // src/opt/escape.ts) when the value is stored in the frame of the C function instead of the heap.
  | { k: "objlit"; layout: Layout; inits: { field: number; value: TExpr }[]; stack: boolean }
  // `new C(args)`: allocates an instance of class C, whose layout is given, and calls the constructor
  // init, if any, with the instance followed by args. The arguments are evaluated first, in order.
  | { k: "new"; layout: Layout; init: FuncSym | undefined; args: TExpr[]; stack: boolean }
  // Property read; see LValue for layout
  | { k: "prop"; obj: TExpr; layout: Layout | undefined; name: string; rep: Rep }
  // A Map operation (see MapFn); args are evaluated in order. stringKeys tells whether the map's keys
  // are strings or numbers; it is used by "new" and by the operations that take a key.
  | { k: "mapfn"; fn: MapFn; args: TExpr[]; stringKeys: boolean }
  // cond ? then : els; the branches have representation rep
  | { k: "cond"; cond: TExpr; then: TExpr; els: TExpr; rep: Rep }
  | { k: "and"; l: TExpr; r: TExpr }
  | { k: "or"; l: TExpr; r: TExpr }
  | { k: "call"; fn: FuncSym; args: TExpr[] }
  // A call of method fn, whose receiver is args[0]. It runs the method in slot fn.vslot of the vtable of
  // the receiver's class: fn or a method that overrides it. cls is the class of the receiver's static
  // type. The optimizer (see src/opt/devirt.ts) sets targets to the methods that the call can run, and
  // direct to the method that every possible class of the receiver has in that slot, which is then
  // called directly.
  | {
    k: "method";
    fn: FuncSym;
    args: TExpr[];
    cls: ClassDesc;
    targets: FuncSym[];
    direct: FuncSym | undefined;
  }
  // An arrow function: a new function value whose C function is fn, with the body body, and whose
  // captured values are caps, in the order of fn.env. For a cell variable of fn.env, the function value
  // holds the cell of the variable that caps reads.
  | { k: "closure"; fn: FuncSym; caps: TExpr[]; body: TStmt[]; stack: boolean }
  // A call of the function value f with the parameter types and the return type of type; f is evaluated
  // before the arguments
  | { k: "fcall"; f: TExpr; type: FnMember; args: TExpr[] }
  // Array.prototype.forEach: calls f, whose type takes the first type.params.length of the element, the
  // index and the array, for each index below the length at the start that is still below the length and
  // is not a hole. The array is evaluated before f.
  | { k: "foreach"; elem: Rep; arr: TExpr; f: TExpr; type: FnMember }
  // A call that the optimizer has replaced with a copy of the callee's body (see src/opt/inline.ts).
  // params, variables of this node only, are initialized with args in order; then body runs, and a
  // return statement of body (outside its nested inline nodes) ends it and gives the value of the node.
  | { k: "inline"; params: VarSym[]; args: TExpr[]; body: TStmt[]; rep: Rep }
  | { k: "log"; args: TExpr[] }
  | { k: "math"; fn: MathFn; args: TExpr[] };

// floor, sqrt, abs, round, sin and cos take one argument. max and min take any number of arguments.
export type MathFn = "floor" | "sqrt" | "abs" | "round" | "max" | "min" | "sin" | "cos";

// String.prototype methods with the receiver as the first argument and every optional argument given
// (slice and substring: start, end; startsWith, includes and indexOf: search, position),
// String.fromCharCode with one argument, Array.prototype.join on an array of strings with the
// separator given, and parseInt with the string and the radix (0 when omitted).
export type StrFn =
  | "charCodeAt"
  | "charAt"
  | "slice"
  | "substring"
  | "startsWith"
  | "includes"
  | "indexOf"
  | "repeat"
  | "fromCharCode"
  | "join"
  | "parseInt";

export function strFnRep(fn: StrFn): Rep {
  if (fn === "charCodeAt" || fn === "indexOf" || fn === "parseInt") return "f64";
  if (fn === "startsWith" || fn === "includes") return "bool";
  return "str";
}

// Array.prototype methods with the receiver as the first argument: "includes" (the search element, on
// arrays of numbers or strings), "pop" (none; the result has representation orUndefinedRep of the element representation), "concat" (one array of
// the same type), "slice" (start and end, both given) and "fill" (the value, start and end, all given).
export type ArrFn = "includes" | "pop" | "concat" | "slice" | "fill";

function arrFnRep(fn: ArrFn): Rep {
  if (fn === "includes") return "bool";
  return "arr";
}

// Operations on maps with their arguments: "new" (none), "copy" (the map to copy), "get", "has" and
// "delete" (the map and the key), "set" (the map, the key and the value as a tagged value) and "size"
// (the map). A key has the representation of the key type.
export type MapFn = "new" | "copy" | "get" | "set" | "has" | "delete" | "size";

export function mapFnRep(fn: MapFn): Rep {
  if (fn === "get") return "val";
  if (fn === "has" || fn === "delete") return "bool";
  if (fn === "size") return "f64";
  return "map";
}

export type TStmt =
  // init is undefined for a variable declared without an initializer whose type does not include
  // undefined; the variable is not read before it is assigned (VarSym.uninit)
  | { k: "decl"; sym: VarSym; init: TExpr | undefined }
  | { k: "expr"; e: TExpr }
  | { k: "if"; cond: TExpr; then: TStmt[]; els: TStmt[] }
  | { k: "while"; cond: TExpr; body: TStmt[] }
  | { k: "dowhile"; body: TStmt[]; cond: TExpr }
  | { k: "for"; init: TStmt[]; cond: TExpr | undefined; update: TExpr | undefined; body: TStmt[] }
  // for (const x of iter): iter is an array expression, evaluated once; the length is read again
  // before every iteration, so elements pushed by the body are visited
  | { k: "forof"; sym: VarSym; iter: TExpr; body: TStmt[] }
  // for-of over the entries of the map iter, evaluated once, in insertion order: entries added by the
  // body are visited, entries deleted before they are reached are not. key and value, when given, are
  // the variables bound to the key and the value of each entry.
  | { k: "mapforof"; key: VarSym | undefined; value: VarSym | undefined; iter: TExpr; body: TStmt[] }
  // The exception is never caught because try/catch is not supported, so the statement ends the
  // program. message is undefined for new Error().
  | { k: "throw"; message: TExpr | undefined }
  // Throws an instance of a class
  | { k: "throwobj"; e: TExpr }
  | { k: "return"; e: TExpr | undefined }
  | { k: "break" }
  | { k: "continue" }
  | { k: "block"; body: TStmt[] }
  // switch: init, the discriminant, is stored in sym; tests are the comparisons of sym with the case
  // expressions (undefined for the default clause), which have no side effects. Control enters the
  // body of the first clause whose test holds, or else of the default clause, and falls through to
  // the following bodies until a break. exhaustive: the checker has proven that some test holds.
  | {
    k: "switch";
    sym: VarSym;
    init: TExpr;
    tests: (TExpr | undefined)[];
    bodies: TStmt[][];
    exhaustive: boolean;
  };

// The code of an intrinsic function (see src/checker/intrinsics.ts)
export type TIntrinsic =
  // Returns the result of the runtime function fn applied to the parameters
  | { k: "runtime"; fn: string }
  // Returns a string that the compiler computes
  | { k: "string"; value: string }
  // runCommand: an object of this layout with the properties code, stdout and stderr
  | { k: "command"; layout: Layout };

export interface TFunc {
  sym: FuncSym;
  body: TStmt[];
  // Set for an intrinsic function, whose body is empty
  intrinsic: TIntrinsic | undefined;
}

export interface TProgram {
  funcs: TFunc[];
  main: TStmt[];
  // Top-level variables that functions and arrow functions reference; they are C globals, and their
  // declarations in main assign them
  globals: VarSym[];
  // Set by the optimizer (src/opt/range.ts): the integers that local variables, by C name, and number
  // properties, by "." and the property name, can hold
  ranges: Map<string, IntRange>;
}

// The integers from lo to hi, both within the range of int32_t
export interface IntRange {
  lo: number;
  hi: number;
}

function repOfMember(m: Member): Rep {
  if (m.k === "num") return "f64";
  if (m.k === "bool") return "bool";
  if (m.k === "str") return "str";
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

// A union of arrays with different element types is still an array pointer, and a union of object
// types is an object pointer. No value has the type never, so its representation is irrelevant.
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

// The representation of the elements of an array with element type t. The elements of `boolean |
// undefined` are bytes ("nbool": false 0, true 1, undefined 2, a hole 3) and the elements of `number |
// undefined` are doubles with undefined and holes as two signaling NaNs ("nf64"), instead of tagged
// values. Expressions handle such an element as a tagged value (elemValueRep).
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

// The representation of the values that expressions read from or store into an array whose elements
// have representation elem
export function elemValueRep(elem: Rep): Rep {
  return elem === "nbool" || elem === "nf64" ? "val" : elem;
}

// The kinds of the members of t ("num", "bool", "str", "arr", "obj", "map" or "fn") other than undefined
// and null, which are falsy, or undefined when t has a member of type unknown or a type parameter. The
// test of ToBoolean of a tagged value of type t needs to look only for the tags of these kinds.
export function truthyKinds(t: Type): string[] | undefined {
  const out: string[] = [];
  for (const m of t) {
    if (m.k === "unknown" || m.k === "param") return undefined;
    if (m.k !== "undef" && m.k !== "null" && !out.includes(m.k)) out.push(m.k);
  }
  return out;
}

// The representation of the union of undefined and a type whose representation is rep
export function orUndefinedRep(rep: Rep): Rep {
  if (rep === "str" || rep === "nstr") return "nstr";
  if (rep === "arr" || rep === "narr") return "narr";
  if (rep === "obj" || rep === "nobj") return "nobj";
  if (rep === "map" || rep === "nmap") return "nmap";
  if (rep === "fn" || rep === "nfn") return "nfn";
  return "val";
}

// The representation of the values of a nullable pointer representation other than undefined and null;
// any other representation itself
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
    case "index":
      return e.checked ? elemValueRep(e.elem) : orUndefinedRep(e.elem);
    case "strfn":
      return strFnRep(e.fn);
    case "mapfn":
      return mapFnRep(e.fn);
    case "arrfn":
      return e.fn === "pop" ? orUndefinedRep(e.elem) : arrFnRep(e.fn);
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

// Whether evaluating the expression can have an observable effect. Observable effects are output,
// writes to variables, arrays, objects and Maps, and exceptions. The emitter uses this function to
// keep JavaScript's left-to-right evaluation order in C.
// Creating an array or object is not an effect, because no other operand can read the new value
// until it is assigned to a variable or a property. Such an assignment is itself an effect.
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
    // A string concatenation throws a RangeError when the result exceeds the maximum string length.
    case "append":
    case "concat":
    // push throws a RangeError when the resulting array exceeds the maximum array length.
    case "push":
    // A cast throws a TypeError when the value does not have the target type.
    case "cast":
      return true;
    // Converting an instance of a class runs its toString method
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
      return hasSideEffect(e.e);
    case "coalesce":
    case "logical":
      return hasSideEffect(e.l) || hasSideEffect(e.r);
    case "seq":
      return hasSideEffect(e.first) || hasSideEffect(e.then);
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
    case "strfn":
      // repeat throws a RangeError for an invalid count, and repeat and join throw one when the result
      // exceeds the maximum string length
      return e.fn === "repeat" || e.fn === "join" || anySideEffect(e.args);
    case "mapfn":
      // set throws a RangeError when the Map already has the maximum number of entries.
      return e.fn === "set" || e.fn === "delete" || anySideEffect(e.args);
    case "arrfn":
      // concat throws a RangeError when the resulting array exceeds the maximum array length.
      return e.fn === "pop" || e.fn === "concat" || e.fn === "fill" || anySideEffect(e.args);
    // new Array throws a RangeError for an invalid length
    case "newarr":
      return true;
    case "index":
      return hasSideEffect(e.arr) || hasSideEffect(e.index);
    case "arith":
    case "cmp":
    case "and":
    case "or":
      return hasSideEffect(e.l) || hasSideEffect(e.r);
    case "math":
      return anySideEffect(e.args);
    // The captured values are variables
    case "closure":
      return false;
  }
}
