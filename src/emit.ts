// C emitter. Translates the typed IR into GNU C (statement expressions are used for temporaries).
//
// JavaScript evaluates operands left to right, while C leaves the order unspecified. When an operand
// has a side effect and another operand is not a constant, all operands are first evaluated into
// temporaries in source order.
//
// String literals become static TsString objects; equal literals share one object.
// Array elements are stored unboxed: a number[] holds doubles, a string[] holds TsString pointers.
// Values of union types are TsValue structs (a tag and a payload).
// Each object layout becomes a C struct whose first member points to the layout's shape, a static
// table of the property names (as numbers) and their offsets. The shape of the instances of a class
// points to a static TsClass with the class's vtable; a method call goes through the vtable of the
// receiver's class.
// Maps are TsMap pointers; their keys are TsMapKey unions and their values TsValue structs.

import { rangeOf } from "./opt/range.ts";
import { exprsOfStmts } from "./opt/walk.ts";
import { numberToString } from "./sys.ts";
import {
  ArithOp,
  ArrFn,
  baseRep,
  ClassDesc,
  elemRepOfType,
  elemValueRep,
  FnMember,
  FuncSym,
  hasSideEffect,
  IntRange,
  isNullableRep,
  Layout,
  LValue,
  MapFn,
  MathFn,
  orUndefinedRep,
  Rep,
  repOf,
  repOfType,
  StrFn,
  TExpr,
  TIntrinsic,
  TProgram,
  TStmt,
  VarSym,
} from "./tir.ts";

interface EmitState {
  // The integer ranges of variables and properties (see src/opt/range.ts)
  ranges: Map<string, IntRange>;
  // The int32_t parameters of the function being emitted that its body does not assign, by C name. Their
  // C parameters keep the doubles that the callers pass, which double arithmetic reads without a
  // conversion from int32_t.
  fixedParams: Map<string, boolean>;
  out: string[];
  indent: number;
  nextTemp: number;
  // String literal value -> C name of its static object
  strings: Map<string, string>;
  stringDecls: string[];
  // Layout id -> number of its C struct and shape
  layouts: Map<string, number>;
  // Layout id of a class's instances -> number of the class's TsClass and vtable
  classes: Map<string, number>;
  layoutDecls: string[];
  // Property name -> number used in shapes
  propNames: Map<string, number>;
  // The C functions of the arrow functions whose function values the emitted code creates, with their
  // bodies, in the order they were reached; arrowsDone counts those already emitted
  arrows: { fn: FuncSym; body: TStmt[] }[];
  arrowsDone: number;
  // While the body of an inline node is emitted: the C variable that receives the returned value (empty
  // for a void body) and the label at the end of the body, to which a return statement jumps
  inlineRet: { v: string; label: string } | undefined;
  // Declarations of the storage of the objects and function values that the C function being emitted
  // keeps in its frame (see src/opt/escape.ts)
  slots: string[];
}

function cType(rep: Rep): string {
  // A nullable pointer has the C type of its pointer representation
  if (isNullableRep(rep)) return cType(baseRep(rep));
  if (rep === "f64") return "double";
  if (rep === "bool") return "bool";
  if (rep === "str") return "TsString*";
  if (rep === "arr") return "TsArray*";
  if (rep === "obj") return "TsObject*";
  if (rep === "map") return "TsMap*";
  if (rep === "fn") return "TsFunc*";
  if (rep === "val") return "TsValue";
  if (rep === "nbool") return "uint8_t";
  if (rep === "nf64") return "double";
  return "void";
}

function hasPointers(rep: Rep): boolean {
  const b = baseRep(rep);
  return b === "str" || b === "arr" || b === "obj" || b === "map" || b === "fn" || b === "val";
}

// Suffix of the runtime functions specialized for a representation (tsac_box_num etc.)
function repName(rep: Rep): string {
  if (rep === "f64") return "num";
  if (rep === "bool") return "bool";
  if (rep === "str") return "str";
  if (rep === "arr") return "arr";
  if (rep === "obj") return "obj";
  if (rep === "map") return "map";
  if (rep === "fn") return "fn";
  return "val";
}

// Result of typeof for a value of a representation other than "val"
function typeofRep(rep: Rep): string {
  if (rep === "f64") return "number";
  if (rep === "bool") return "boolean";
  if (rep === "str") return "string";
  if (rep === "fn") return "function";
  return "object";
}

// TsValue tags tested by `typeof v === name`; empty when no tsac value has that typeof
function typeofTags(name: string): string[] {
  if (name === "undefined") return ["TSAC_TAG_UNDEFINED"];
  if (name === "number") return ["TSAC_TAG_NUMBER"];
  if (name === "boolean") return ["TSAC_TAG_BOOLEAN"];
  if (name === "string") return ["TSAC_TAG_STRING"];
  if (name === "object") return ["TSAC_TAG_ARRAY", "TSAC_TAG_OBJECT", "TSAC_TAG_MAP", "TSAC_TAG_NULL"];
  if (name === "function") return ["TSAC_TAG_FUNCTION"];
  return [];
}

// Evaluates e for its side effects and yields the C expression `value`
function after(st: EmitState, e: TExpr, value: string): string {
  if (!hasSideEffect(e)) return value;
  return "((void)" + expr(st, e) + ", " + value + ")";
}

// The TsValue tag of the values of a pointer representation
function pointerTag(rep: Rep): string {
  if (rep === "str") return "TSAC_TAG_STRING";
  if (rep === "obj") return "TSAC_TAG_OBJECT";
  if (rep === "map") return "TSAC_TAG_MAP";
  if (rep === "fn") return "TSAC_TAG_FUNCTION";
  return "TSAC_TAG_ARRAY";
}

// The C value code of representation `from` in representation `to`. The static type guarantees that
// the value has a representation in `to` (see the unbox node).
function convert(code: string, from: Rep, to: Rep): string {
  if (from === to) return code;
  if (to === "val") {
    if (isNullableRep(from)) return "tsac_box_nptr(" + code + ", " + pointerTag(baseRep(from)) + ")";
    return "tsac_box_" + repName(from) + "(" + code + ")";
  }
  if (from === "val") {
    if (isNullableRep(to)) return "((" + cType(to) + ")tsac_unbox_nptr(" + code + "))";
    return code + ".u." + payload(to);
  }
  // A pointer and a nullable pointer of the same kind have the same C type
  return code;
}

// Member of TsValue's payload union holding a value of the representation
function payload(rep: Rep): string {
  if (rep === "f64") return "num";
  if (rep === "bool") return "boolean";
  if (rep === "str") return "str";
  if (rep === "obj") return "obj";
  if (rep === "map") return "map";
  if (rep === "fn") return "fn";
  return "arr";
}

// Comment text showing a string literal; characters other than printable ASCII are escaped.
function literalComment(v: string): string {
  let out = '"';
  let i = 0;
  while (i < v.length) {
    const c = v.charCodeAt(i);
    if (c === 92) out += "\\\\";
    else if (c >= 32 && c < 127) out += v.slice(i, i + 1);
    else out += "\\u" + hex4(c);
    i += 1;
  }
  return out + '"';
}

// A C string literal holding the UTF-8 encoding of v. Characters other than printable ASCII are
// written as octal escapes; '?' is escaped so that no trigraph forms. A lone surrogate is encoded as
// U+FFFD.
function cString(v: string): string {
  let out = '"';
  let i = 0;
  while (i < v.length) {
    let c = v.charCodeAt(i);
    i += 1;
    if (c === 34 || c === 92 || c === 63) {
      out += "\\" + v.slice(i - 1, i);
      continue;
    }
    if (c >= 32 && c < 127) {
      out += v.slice(i - 1, i);
      continue;
    }
    if (c >= 0xd800 && c < 0xdc00 && i < v.length) {
      const d = v.charCodeAt(i);
      if (d >= 0xdc00 && d < 0xe000) {
        c = 0x10000 + (c - 0xd800) * 1024 + (d - 0xdc00);
        i += 1;
      }
    }
    if (c >= 0xd800 && c < 0xe000) c = 0xfffd;
    const bytes: number[] = [];
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) {
      bytes.push(0xc0 + Math.floor(c / 64));
      bytes.push(0x80 + c % 64);
    } else if (c < 0x10000) {
      bytes.push(0xe0 + Math.floor(c / 4096));
      bytes.push(0x80 + Math.floor(c / 64) % 64);
      bytes.push(0x80 + c % 64);
    } else {
      bytes.push(0xf0 + Math.floor(c / 262144));
      bytes.push(0x80 + Math.floor(c / 4096) % 64);
      bytes.push(0x80 + Math.floor(c / 64) % 64);
      bytes.push(0x80 + c % 64);
    }
    for (const b of bytes) out += "\\" + Math.floor(b / 64) + Math.floor(b / 8) % 8 + b % 8;
  }
  return out + '"';
}

function hex4(c: number): string {
  const digits = "0123456789abcdef";
  let out = "";
  let v = c;
  let n = 0;
  while (n < 4) {
    const d = v % 16;
    out = digits.slice(d, d + 1) + out;
    v = Math.floor(v / 16);
    n += 1;
  }
  return out;
}

function stringLiteral(st: EmitState, v: string): string {
  const known = st.strings.get(v);
  if (known !== undefined) return "(&" + known + ")";
  const name = "str_" + st.strings.size;
  st.strings.set(v, name);
  const units: string[] = [];
  let i = 0;
  while (i < v.length) {
    units.push("" + v.charCodeAt(i));
    i += 1;
  }
  st.stringDecls.push(
    "static TsString " + name + " = {" + v.length + ", {" + units.join(", ") + "}}; // " + literalComment(v),
  );
  return "(&" + name + ")";
}

function numLiteral(v: number): string {
  if (v !== v) return "NAN";
  if (v === Infinity) return "INFINITY";
  const s = numberToString(v);
  if (s.includes(".") || s.includes("e")) return s;
  return s + ".0";
}

function propName(st: EmitState, name: string): number {
  const known = st.propNames.get(name);
  if (known !== undefined) return known;
  const n = st.propNames.size;
  st.propNames.set(name, n);
  return n;
}

// C member name of a property; the prefix keeps C keywords out
function fieldName(name: string): string {
  return "p_" + name;
}

// Number of the C struct `TsObj_<n>` and the shape `tsac_shape_<n>` of a layout. The struct starts with
// a member of type TsObject, or of the struct of the base class for a derived class. Code reads the
// shape through TsObject and the properties of a base class through its struct, and C allows these
// accesses to an object in a C variable (see src/opt/escape.ts) only when its type contains those types.
function layoutNumber(st: EmitState, layout: Layout): number {
  const known = st.layouts.get(layout.id);
  if (known !== undefined) return known;
  const base = layout.cls === undefined ? undefined : layout.cls.base;
  let members = " TsObject base;";
  let inherited = 0;
  if (base !== undefined) {
    members = " TsObj_" + layoutNumber(st, base.layout) + " base;";
    inherited = base.layout.fields.length;
  }
  const n = st.layouts.size;
  st.layouts.set(layout.id, n);
  const struct = "TsObj_" + n;
  const entries: string[] = [];
  let i = 0;
  for (const f of layout.fields) {
    if (i >= inherited) members += " " + cType(f.rep) + " " + fieldName(f.name) + ";";
    i += 1;
    const tag = isNullableRep(f.rep) ? pointerTag(baseRep(f.rep)) : "0";
    entries.push(
      "{" + propName(st, f.name) + ", offsetof(" + struct + ", " + fieldPath(layout, f.name) + "), " + tag +
        "}",
    );
  }
  st.layoutDecls.push("typedef struct {" + members + " } " + struct + ";");
  // A class without properties has an empty layout, and C has no empty arrays
  let fields = "NULL";
  if (entries.length > 0) {
    st.layoutDecls.push(
      "static const TsShapeField tsac_shape_" + n + "_fields[] = {" + entries.join(", ") + "};",
    );
    fields = "tsac_shape_" + n + "_fields";
  }
  const cls = layout.cls === undefined ? "NULL" : "&tsac_class_" + classNumber(st, layout.cls);
  st.layoutDecls.push(
    "static const TsShape tsac_shape_" + n + " = {" + layout.fields.length + ", " + fields + ", " + cls +
      "};",
  );
  return n;
}

// Number of the TsClass `tsac_class_<n>` of a class and of its vtable `tsac_vtable_<n>`
function classNumber(st: EmitState, cls: ClassDesc): number {
  const known = st.classes.get(cls.layout.id);
  if (known !== undefined) return known;
  const base = cls.base === undefined ? "NULL" : "&tsac_class_" + classNumber(st, cls.base);
  const n = st.classes.size;
  st.classes.set(cls.layout.id, n);
  let vtable = "NULL";
  if (cls.vtable.length > 0) {
    const entries: string[] = [];
    for (const fn of cls.vtable) entries.push("(void (*)(void))" + fn.cname);
    st.layoutDecls.push("static void (*const tsac_vtable_" + n + "[])(void) = {" + entries.join(", ") + "};");
    vtable = "tsac_vtable_" + n;
  }
  const ts = cls.toString;
  const toString = ts === undefined ? "NULL" : "(TsString * (*)(TsObject *))" + ts.cname;
  st.layoutDecls.push(
    "static const TsClass tsac_class_" + n + " = {" + cString(cls.name) + ", " + base + ", " + vtable + ", " +
      toString + "};",
  );
  return n;
}

// The member designator of property name in the struct of layout
function fieldPath(layout: Layout, name: string): string {
  const base = layout.cls === undefined ? undefined : layout.cls.base;
  if (base !== undefined && hasField(base.layout, name)) return "base." + fieldPath(base.layout, name);
  return fieldName(name);
}

// The layout of the class among cls and its base classes that declares property name
function declaringLayout(cls: ClassDesc, name: string): Layout {
  let c = cls;
  let base = c.base;
  while (base !== undefined && hasField(base.layout, name)) {
    c = base;
    base = c.base;
  }
  return c.layout;
}

function hasField(layout: Layout, name: string): boolean {
  for (const f of layout.fields) {
    if (f.name === name) return true;
  }
  return false;
}

// Whether objects of the layout hold a pointer that the garbage collector must scan
function layoutHasPointers(layout: Layout): boolean {
  for (const f of layout.fields) {
    if (hasPointers(f.rep)) return true;
  }
  return false;
}

// Address of property `name` of the object in the C variable obj, whose static type has the given
// layout: direct when the object has that layout or the layout is a class's, otherwise looked up in
// the object's shape. Without a layout (a union of object types) the property is always looked up.
function fieldAddr(st: EmitState, obj: string, layout: Layout | undefined, name: string, rep: Rep): string {
  const ct = cType(rep);
  const lookup = "(" + ct + "*)((char*)" + obj + " + tsac_shape_offset(" + obj + "->shape, " +
    propName(st, name) + "))";
  if (layout === undefined) return lookup;
  // An object of a class type is an instance of the class or of a derived class, whose layout starts
  // with the fields of the class. Every access to a property goes through the struct of the class that
  // declares it, so that the C compiler sees one type for all accesses to it.
  const cls = layout.cls;
  if (cls !== undefined) {
    return "&((TsObj_" + layoutNumber(st, declaringLayout(cls, name)) + "*)" + obj + ")->" + fieldName(name);
  }
  const n = layoutNumber(st, layout);
  return "(" + obj + "->shape == &tsac_shape_" + n + " ? &((TsObj_" + n + "*)" + obj + ")->" +
    fieldName(name) + " : " + lookup + ")";
}

// The C lvalue of a variable. The C variable of a cell variable points to its cell.
function varRef(sym: VarSym): string {
  return sym.cell ? "(*" + sym.cname + ")" : sym.cname;
}

// Whether the C variable of sym is an int32_t, which holds a number that is an integer in its range (see
// src/opt/range.ts). Reads that need a double convert it.
function isIntVar(st: EmitState, sym: VarSym): boolean {
  return !sym.cell && !sym.global && st.ranges.has(sym.cname);
}

// A C statement that declares sym with the value of init, or with zero when init is undefined (sym is
// then not read before it is assigned)
function declareExpr(st: EmitState, sym: VarSym, init: TExpr | undefined): string {
  if (isIntVar(st, sym)) {
    return "int32_t " + sym.cname + " = " + (init === undefined ? "0" : intExpr(st, init)) + ";";
  }
  return declare(sym, init === undefined ? zeroValue(repOfType(sym.declared)) : expr(st, init));
}

// The operators whose C int32_t operation gives the number that JavaScript computes when the operands
// and the result are int32_t integers
function isIntOp(op: string): boolean {
  return op === "+" || op === "-" || op === "*" || op === "%" || op === "&" || op === "|" || op === "^";
}

function intLiteral(v: number): string {
  if (v === -2147483648) return "(-2147483647 - 1)";
  return v < 0 ? "(" + v + ")" : "" + v;
}

// e as a C int32_t expression; e is a number expression whose value is an int32_t integer, which its
// range or the context guarantees
function intExpr(st: EmitState, e: TExpr): string {
  if (e.k === "num" && rangeOf(st.ranges, e) !== undefined) return intLiteral(e.v);
  if (e.k === "var" && isIntVar(st, e.sym)) return e.sym.cname;
  if (e.k === "arith" && isIntOp(e.op) && rangeOf(st.ranges, e) !== undefined) {
    return intBinary(st, e.op, e.l, e.r);
  }
  return "((int32_t)" + expr(st, e) + ")";
}

// ToInt32 of the number expression e as a C int32_t expression
function int32Of(st: EmitState, e: TExpr): string {
  return rangeOf(st.ranges, e) !== undefined ? intExpr(st, e) : "tsac_to_int32(" + expr(st, e) + ")";
}

// `l op r` on int32_t operands, evaluated in order. For an arithmetic operator both operands have
// ranges; a bitwise operator converts an operand without a range with ToInt32.
function intBinary(st: EmitState, op: string, l: TExpr, r: TExpr): string {
  const a = int32Of(st, l);
  const b = int32Of(st, r);
  if (!((hasSideEffect(l) || hasSideEffect(r)) && !isConstant(l) && !isConstant(r))) {
    return "(" + a + " " + op + " " + b + ")";
  }
  const x = temp(st);
  const y = temp(st);
  return "({ int32_t " + x + " = " + a + "; int32_t " + y + " = " + b + "; " + x + " " + op + " " + y +
    "; })";
}

// The C type of a variable that holds the value of sym, or the pointer to its cell
function varCType(sym: VarSym): string {
  return cType(repOfType(sym.declared)) + (sym.cell ? "*" : "");
}

// A C statement that declares sym with the value init, allocating its cell for a cell variable
function declare(sym: VarSym, init: string): string {
  if (sym.global) return sym.cname + " = " + init + ";";
  const rep = repOfType(sym.declared);
  if (!sym.cell) return cType(rep) + " " + sym.cname + " = " + init + ";";
  return varCType(sym) + " " + sym.cname + " = tsac_cell_new(sizeof(" + cType(rep) + "), " +
    (hasPointers(rep) ? "true" : "false") + "); *" + sym.cname + " = " + init + ";";
}

// An assignment target as a C lvalue. For a property, `pre` declares temporaries that evaluate the
// object and compute the property's address; it must run before the assigned value is evaluated.
function lvalue(st: EmitState, lv: LValue): { pre: string; ref: string } {
  if (lv.k === "var") return { pre: "", ref: varRef(lv.sym) };
  if (lv.k !== "prop") throw new Error("an element or a length is not a C lvalue");
  const o = temp(st);
  const p = temp(st);
  const pre = "TsObject* " + o + " = " + expr(st, lv.obj) + "; " + cType(lv.rep) + "* " + p + " = " +
    fieldAddr(st, o, lv.layout, lv.name, lv.rep) + "; ";
  return { pre: pre, ref: "(*" + p + ")" };
}

function temp(st: EmitState): string {
  const t = "t" + st.nextTemp;
  st.nextTemp += 1;
  return t;
}

function isConstant(e: TExpr): boolean {
  return e.k === "num" || e.k === "bool" || e.k === "str" || e.k === "undef" || e.k === "null";
}

// Evaluates operands in order. Returns C declarations of temporaries and the operand expressions
// to use afterwards. Temporaries are needed when an operand has a side effect and another operand
// is not a constant: the other operand could observe the effect (`(x = 1) + x`) or have an effect
// of its own.
function sequence(st: EmitState, operands: TExpr[]): { decls: string; vals: string[] } {
  let effects = 0;
  let nonConstant = 0;
  for (const o of operands) {
    if (hasSideEffect(o)) effects += 1;
    if (!isConstant(o)) nonConstant += 1;
  }
  const needTemps = effects > 0 && nonConstant >= 2;
  const vals: string[] = [];
  if (!needTemps) {
    for (const o of operands) vals.push(expr(st, o));
    return { decls: "", vals: vals };
  }
  let decls = "";
  for (const o of operands) {
    const t = temp(st);
    decls += cType(repOf(o)) + " " + t + " = " + expr(st, o) + "; ";
    vals.push(t);
  }
  return { decls: decls, vals: vals };
}

// The instance of a class that e converts to a string, if e is such a conversion
function objectConversion(e: TExpr): TExpr | undefined {
  return e.k === "tostr" && repOf(e.e) === "obj" ? e.e : undefined;
}

// The C expression e preceded by the C declarations and statements decls
function withDecls(decls: string, e: string): string {
  if (decls.length === 0) return e;
  return "({ " + decls + e + "; })";
}

function elemRef(arr: string, elem: Rep, index: string): string {
  return "TSAC_ARR_DATA(" + arr + ", " + cType(elem) + ")[" + index + "]";
}

// The element of arr at index in representation elemValueRep(elem); a hole reads as undefined
function elemRead(arr: string, elem: Rep, index: string): string {
  const read = elemRef(arr, elem, index);
  if (elem === "val") return "tsac_unhole(" + read + ")";
  if (isNullableRep(elem)) return "((" + cType(elem) + ")tsac_unhole_ptr(" + read + "))";
  return elemLoaded(elem, read);
}

// The element of arr at k in representation orUndefinedRep(elem), or undefined when k is negative
function elemOrUndefined(arr: string, elem: Rep, k: string): string {
  const rep = orUndefinedRep(elem);
  const undef = rep === "val" ? "TSAC_UNDEFINED" : "NULL";
  return k + " < 0 ? " + undef + " : " + convert(elemRead(arr, elem, k), elemValueRep(elem), rep);
}

// The C value that stores value, in representation elemValueRep(elem), as an element of representation
// elem
function elemStored(elem: Rep, value: string): string {
  return elem === "nbool" || elem === "nf64" ? "tsac_" + elem + "_from_val(" + value + ")" : value;
}

// " || " and a C condition that tells whether the element ref of representation elem is a hole, or "" for
// representations that have no holes
function holeTest(ref: string, elem: Rep): string {
  if (elem === "val") return " || " + ref + ".tag == TSAC_TAG_HOLE";
  if (elem === "nbool") return " || " + ref + " == TSAC_NBOOL_HOLE";
  if (elem === "nf64") return " || tsac_nf64_is_hole(" + ref + ")";
  return isNullableRep(elem) ? " || " + ref + " == TSAC_HOLE_PTR" : "";
}

// The value of the element read, which has the C type of the element representation elem (a nullable
// pointer as void *), in representation elemValueRep(elem)
function elemLoaded(elem: Rep, read: string): string {
  if (elem === "nbool" || elem === "nf64") return "tsac_" + elem + "_to_val(" + read + ")";
  return isNullableRep(elem) ? "(" + cType(elem) + ")" + read : read;
}

// Suffix of the runtime functions that read and write elements of representation elem (tsac_arr_get
// etc.), for an element type that includes undefined
function elemAccessSuffix(elem: Rep): string {
  if (elem === "nbool" || elem === "nf64") return "_" + elem;
  return isNullableRep(elem) ? "_ptr" : "";
}

// A new object of the layout, with its properties uninitialized
function objNew(st: EmitState, layout: Layout, stack: boolean): string {
  const n = layoutNumber(st, layout);
  // The compound literal sets the properties to zero, as the garbage collector does for new memory
  if (stack) {
    const v = slot(st, "TsObj_" + n);
    return "(" + v + " = (TsObj_" + n + "){&tsac_shape_" + n + "}, (TsObject*)&" + v + ")";
  }
  return "tsac_obj_new(sizeof(TsObj_" + n + "), &tsac_shape_" + n + ", " +
    (layoutHasPointers(layout) ? "true" : "false") + ")";
}

// A new variable in the frame of the C function being emitted
function slot(st: EmitState, ctype: string): string {
  const v = temp(st);
  st.slots.push(ctype + " " + v + ";");
  return v;
}

// `target op= value`, or `target += value` on strings when op is undefined
function compoundAssign(st: EmitState, target: LValue, op: ArithOp | undefined, value: TExpr): string {
  const lv = lvalue(st, target);
  if (!hasSideEffect(value)) {
    return withDecls(lv.pre, "(" + lv.ref + " = " + combine(op, lv.ref, expr(st, value)) + ")");
  }
  const t = temp(st);
  const u = temp(st);
  const ty = op === undefined ? "TsString*" : "double";
  return withDecls(
    lv.pre,
    "({ " + ty + " " + t + " = " + lv.ref + "; " + ty + " " + u + " = " + expr(st, value) + "; " + lv.ref +
      " = " + combine(op, t, u) + "; })",
  );
}

function combine(op: ArithOp | undefined, l: string, r: string): string {
  if (op === undefined) return "tsac_str_concat(" + l + ", " + r + ")";
  return arith(op, l, r);
}

function strFnName(fn: StrFn): string {
  switch (fn) {
    case "charCodeAt":
      return "tsac_str_char_code_at";
    case "parseInt":
      return "tsac_parse_int";
    case "charAt":
      return "tsac_str_char_at";
    case "slice":
      return "tsac_str_slice";
    case "substring":
      return "tsac_str_substring";
    case "startsWith":
      return "tsac_str_starts_with";
    case "includes":
      return "tsac_str_includes";
    case "indexOf":
      return "tsac_str_index_of";
    case "repeat":
      return "tsac_str_repeat";
    case "fromCharCode":
      return "tsac_str_from_char_code";
    case "join":
      return "tsac_arr_join";
  }
}

function mapFnName(fn: MapFn): string {
  switch (fn) {
    case "new":
      return "tsac_map_new";
    case "copy":
      return "tsac_map_copy";
    case "get":
      return "tsac_map_get";
    case "set":
      return "tsac_map_set";
    case "has":
      return "tsac_map_has";
    case "delete":
      return "tsac_map_delete";
    case "size":
      return "tsac_map_size";
  }
}

// A key in the representation of the key type as a TsMapKey
function mapKey(stringKeys: boolean, key: string): string {
  return "(TsMapKey){." + (stringKeys ? "str" : "num") + " = " + key + "}";
}

// The value of a map entry (a TsValue) in the representation rep
function entryValue(entry: string, rep: Rep): string {
  return convert(entry + "->value", "val", rep);
}

function pushFn(elem: Rep): string {
  if (elem === "f64") return "tsac_arr_push_f64";
  if (elem === "bool") return "tsac_arr_push_bool";
  if (elem === "val" || elem === "nbool" || elem === "nf64") return "tsac_arr_push_" + elem;
  return "tsac_arr_push_ptr";
}

function arrFnName(fn: ArrFn, elem: Rep): string {
  if (fn === "includes") return elem === "str" ? "tsac_arr_includes_str" : "tsac_arr_includes_f64";
  if (fn === "concat") return "tsac_arr_concat";
  if (fn === "slice") return "tsac_arr_slice";
  if (fn === "fill") {
    const own = elem === "f64" || elem === "bool" || elem === "val" || elem === "nbool" || elem === "nf64";
    return "tsac_arr_fill_" + (own ? elem : "ptr");
  }
  return "tsac_arr_pop";
}

// C's floor, sqrt and fabs give the results that ECMAScript specifies. ECMAScript leaves the precision of
// sin and cos to the implementation, so their results may differ from V8's in the last bit; C's sin
// and cos are used. C's round, fmax and fmin differ
// from Math.round, Math.max and Math.min for halves, NaN and signed zeros, so the runtime implements
// these three.
function mathCall(fn: MathFn, args: string[]): string {
  if (fn === "max" || fn === "min") {
    if (args.length === 0) return fn === "max" ? "(-INFINITY)" : "INFINITY";
    let acc = args[0] ?? "";
    for (let i = 1; i < args.length; i++) acc = "tsac_math_" + fn + "(" + acc + ", " + (args[i] ?? "") + ")";
    return acc;
  }
  const arg = args[0] ?? "";
  if (fn === "abs") return "fabs(" + arg + ")";
  if (fn === "round") return "tsac_math_round(" + arg + ")";
  return fn + "(" + arg + ")";
}

// Whether the tagged value in the C variable v is a truthy value of the kind (see truthyKinds)
function truthyKindTest(kind: string, v: string): string {
  if (kind === "bool") return "(" + v + ".tag == TSAC_TAG_BOOLEAN && " + v + ".u.boolean)";
  if (kind === "num") {
    const n = v + ".u.num";
    return "(" + v + ".tag == TSAC_TAG_NUMBER && " + n + " == " + n + " && " + n + " != 0)";
  }
  if (kind === "str") return "(" + v + ".tag == TSAC_TAG_STRING && " + v + ".u.str->len != 0)";
  if (kind === "arr") return "(" + v + ".tag == TSAC_TAG_ARRAY)";
  if (kind === "obj") return "(" + v + ".tag == TSAC_TAG_OBJECT)";
  if (kind === "map") return "(" + v + ".tag == TSAC_TAG_MAP)";
  return "(" + v + ".tag == TSAC_TAG_FUNCTION)";
}

// ToBoolean of the C variable v of representation rep, as a C condition. kinds limits the tags of a
// tagged value (see truthyKinds).
function truthyTest(rep: Rep, v: string, kinds: string[] | undefined): string {
  if (rep === "bool") return v;
  // NaN fails v == v
  if (rep === "f64") return "(" + v + " == " + v + " && " + v + " != 0)";
  if (rep === "str") return "(" + v + "->len != 0)";
  if (rep === "val") {
    if (kinds === undefined) return "tsac_truthy(" + v + ")";
    const tests: string[] = [];
    for (const kind of kinds) tests.push(truthyKindTest(kind, v));
    return tests.length === 0 ? "((void)" + v + ", false)" : "(" + tests.join(" || ") + ")";
  }
  if (isNullableRep(rep)) {
    return rep === "nstr" ? "(TSAC_IS_PTR(" + v + ") && " + v + "->len != 0)" : "TSAC_IS_PTR(" + v + ")";
  }
  return "((void)" + v + ", true)";
}

function arith(op: string, l: string, r: string): string {
  if (op === "%") return "fmod(" + l + ", " + r + ")";
  if (op === "&" || op === "|" || op === "^") {
    return "((double)(tsac_to_int32(" + l + ") " + op + " tsac_to_int32(" + r + ")))";
  }
  // The shift count is the right operand modulo 32. A left shift is done on uint32_t, where C defines
  // the bits shifted out; converting the result to int32_t keeps the low 32 bits (GCC defines the
  // conversion of an out-of-range value, and >> on a negative int32_t, as two's complement).
  const count = "(tsac_to_uint32(" + r + ") & 31)";
  if (op === "<<") return "((double)(int32_t)((uint32_t)tsac_to_int32(" + l + ") << " + count + "))";
  if (op === ">>") return "((double)(tsac_to_int32(" + l + ") >> " + count + "))";
  if (op === ">>>") return "((double)(tsac_to_uint32(" + l + ") >> " + count + "))";
  return "(" + l + " " + op + " " + r + ")";
}

function expr(st: EmitState, e: TExpr): string {
  switch (e.k) {
    case "num":
      return numLiteral(e.v);
    case "bool":
      return e.v ? "true" : "false";
    case "str":
      return stringLiteral(st, e.v);
    case "undef":
      return "TSAC_UNDEFINED";
    case "null":
      return "TSAC_NULL";
    case "var":
      if (st.fixedParams.has(e.sym.cname)) return paramName(st, e.sym);
      return isIntVar(st, e.sym) ? "((double)" + e.sym.cname + ")" : varRef(e.sym);
    case "assign": {
      const target = e.target;
      if (target.k === "var" && isIntVar(st, target.sym)) {
        const v = target.sym.cname;
        if (!hasSideEffect(e.value)) return "((double)(" + v + " = " + intExpr(st, e.value) + "))";
        // The value is evaluated before the store, which must not be unsequenced with a store inside it
        const t = temp(st);
        return "({ int32_t " + t + " = " + intExpr(st, e.value) + "; " + v + " = " + t + "; (double)" + t +
          "; })";
      }
      if (target.k === "elem" || target.k === "arrlen") {
        const a = temp(st);
        const v = temp(st);
        let code = "({ TsArray* " + a + " = " + expr(st, target.arr) + "; ";
        if (target.k === "elem") {
          const i = temp(st);
          const elem = target.elem;
          const tag = isNullableRep(elem) ? ", " + pointerTag(baseRep(elem)) : "";
          const ir = rangeOf(st.ranges, target.index);
          const intIndex = ir !== undefined;
          code += (intIndex ? "int32_t " + i + " = " + intExpr(st, target.index) : "double " + i + " = " +
            expr(st, target.index)) +
            "; " + cType(elemValueRep(elem)) + " " + v + " = " + expr(st, e.value) + "; ";
          const stored = elemStored(elem, v);
          const set = "tsac_arr_set" + elemAccessSuffix(elem);
          if (intIndex) {
            // An int32_t index names an element exactly when it is below the length as a uint32_t; a negative
            // index becomes at least 2^31, which is above any length
            code += "if ((uint32_t)" + i + " < " + a + "->len) " + elemRef(a, elem, i) + " = " + stored +
              "; else " +
              set + "_slow(" + a + ", (double)" + i + ", " + stored + tag + "); ";
          } else {
            code += set + "(" + a + ", " + i + ", " + stored + tag + "); ";
          }
        } else {
          code += "double " + v + " = " + expr(st, e.value) + "; tsac_arr_set_length(" + a + ", " + v + "); ";
        }
        return code + v + "; })";
      }
      // The value is evaluated before the store; a store inside the value must not be unsequenced
      // with the outer store (`x = (x = 5) + 1`)
      const lv = lvalue(st, target);
      if (!hasSideEffect(e.value)) return withDecls(lv.pre, "(" + lv.ref + " = " + expr(st, e.value) + ")");
      const t = temp(st);
      return withDecls(
        lv.pre,
        "({ " + cType(repOf(e.value)) + " " + t + " = " + expr(st, e.value) + "; " + lv.ref + " = " + t +
          "; })",
      );
    }
    case "compound": {
      const target = e.target;
      if (target.k !== "var" || !isIntVar(st, target.sym)) return compoundAssign(st, target, e.op, e.value);
      if (hasSideEffect(e.value)) return "((double)" + compoundAssign(st, target, e.op, e.value) + ")";
      const sum: TExpr = { k: "arith", op: e.op, l: { k: "var", sym: target.sym }, r: e.value };
      return "((double)(" + target.sym.cname + " = " + intExpr(st, sum) + "))";
    }
    case "append":
      return compoundAssign(st, e.target, undefined, e.value);
    case "update": {
      const lv = lvalue(st, e.target);
      const code = withDecls(lv.pre, e.prefix ? "(" + e.op + lv.ref + ")" : "(" + lv.ref + e.op + ")");
      return e.target.k === "var" && isIntVar(st, e.target.sym) ? "((double)" + code + ")" : code;
    }
    case "neg":
      return "(-" + expr(st, e.e) + ")";
    case "bitnot":
      return "((double)~tsac_to_int32(" + expr(st, e.e) + "))";
    case "not":
      return "(!" + expr(st, e.e) + ")";
    case "arith": {
      if (isIntOp(e.op) && rangeOf(st.ranges, e) !== undefined) {
        return "((double)" + intBinary(st, e.op, e.l, e.r) + ")";
      }
      const s = sequence(st, [e.l, e.r]);
      return withDecls(s.decls, arith(e.op, s.vals[0] ?? "", s.vals[1] ?? ""));
    }
    case "cmp": {
      if (e.rep === "f64" && rangeOf(st.ranges, e.l) !== undefined && rangeOf(st.ranges, e.r) !== undefined) {
        return intBinary(st, e.op === "===" ? "==" : e.op === "!==" ? "!=" : e.op, e.l, e.r);
      }
      const s = sequence(st, [e.l, e.r]);
      const l = s.vals[0] ?? "";
      const r = s.vals[1] ?? "";
      if (e.rep === "str") {
        if (e.op === "===") return withDecls(s.decls, "tsac_str_eq(" + l + ", " + r + ")");
        if (e.op === "!==") return withDecls(s.decls, "(!tsac_str_eq(" + l + ", " + r + "))");
        return withDecls(s.decls, "(tsac_str_compare(" + l + ", " + r + ") " + e.op + " 0)");
      }
      if (e.rep === "nstr") {
        // Equal when both are the same pointer (undefined, null or a string) or strings with equal contents
        const a = temp(st);
        const b = temp(st);
        const strs = "TSAC_IS_PTR(" + a + ") && TSAC_IS_PTR(" + b + ")";
        const eq = "(" + a + " == " + b + " || (" + strs + " && tsac_str_eq(" + a + ", " + b + ")))";
        return withDecls(
          s.decls,
          "({ TsString* " + a + " = " + l + "; TsString* " + b + " = " + r + "; " +
            (e.op === "===" ? eq : "!" + eq) +
            "; })",
        );
      }
      if (e.rep === "val") {
        if (e.op === "===") return withDecls(s.decls, "tsac_val_eq(" + l + ", " + r + ")");
        return withDecls(s.decls, "(!tsac_val_eq(" + l + ", " + r + "))");
      }
      const op = e.op === "===" ? "==" : e.op === "!==" ? "!=" : e.op;
      return withDecls(s.decls, "(" + l + " " + op + " " + r + ")");
    }
    case "isundef":
    case "isnull": {
      const tag = e.k === "isundef" ? "TSAC_TAG_UNDEFINED" : "TSAC_TAG_NULL";
      const rep = repOf(e.e);
      if (rep === "val") return "(" + expr(st, e.e) + ".tag == " + tag + ")";
      if (isNullableRep(rep)) {
        return "(" + expr(st, e.e) + " == " + (e.k === "isundef" ? "NULL" : "TSAC_NULL_PTR") + ")";
      }
      // A value of another representation is neither undefined nor null
      return after(st, e.e, "false");
    }
    case "box":
      return convert(expr(st, e.e), repOf(e.e), "val");
    case "unbox":
      return convert(expr(st, e.e), repOf(e.e), e.rep);
    case "truthy": {
      const rep = repOf(e.e);
      const t = temp(st);
      return "({ " + cType(rep) + " " + t + " = " + expr(st, e.e) + "; " + truthyTest(rep, t, e.kinds) +
        "; })";
    }
    case "seq":
      return after(st, e.first, expr(st, e.then));
    case "logical": {
      // The right operand is evaluated only when the left one does not decide the value
      const t = temp(st);
      const test = truthyTest(e.rep, t, e.kinds);
      const r = expr(st, e.r);
      return "({ " + cType(e.rep) + " " + t + " = " + expr(st, e.l) + "; " +
        (e.op === "&&" ? test + " ? " + r + " : " + t : test + " ? " + t + " : " + r) + "; })";
    }
    case "coalesce": {
      const t = temp(st);
      const rep = repOf(e.l);
      const nullish = rep === "val"
        ? t + ".tag == TSAC_TAG_UNDEFINED || " + t + ".tag == TSAC_TAG_NULL"
        : "!TSAC_IS_PTR(" + t + ")";
      return "({ " + cType(rep) + " " + t + " = " + expr(st, e.l) + "; " + nullish + " ? " + expr(st, e.r) +
        " : " + convert(t, rep, e.rep) + "; })";
    }
    // A nullable pointer is converted to a string, and its typeof is taken, as a tagged value
    case "tostr": {
      const rep = repOf(e.e);
      if (isNullableRep(rep)) return "tsac_str_from_val(" + convert(expr(st, e.e), rep, "val") + ")";
      return "tsac_str_from_" + repName(rep) + "(" + expr(st, e.e) + ")";
    }
    case "typeof": {
      const rep = repOf(e.e);
      if (rep === "val" || isNullableRep(rep)) {
        return "tsac_typeof(" + convert(expr(st, e.e), rep, "val") + ")";
      }
      return after(st, e.e, stringLiteral(st, typeofRep(rep)));
    }
    case "typeis": {
      const rep = repOf(e.e);
      if (rep !== "val" && !isNullableRep(rep)) {
        return after(st, e.e, typeofRep(rep) === e.name ? "true" : "false");
      }
      const tags = typeofTags(e.name);
      if (tags.length === 0) return after(st, e.e, "false");
      const t = temp(st);
      const tests: string[] = [];
      for (const tag of tags) tests.push(t + ".tag == " + tag);
      return "({ TsValue " + t + " = " + convert(expr(st, e.e), rep, "val") + "; " + tests.join(" || ") +
        "; })";
    }
    case "cast": {
      let mask = 0;
      for (const t of e.tags) {
        let bit = 1;
        for (let i = 0; i < t; i++) bit *= 2;
        mask += bit;
      }
      const arrType = e.arrType === undefined ? "NULL" : cString(e.arrType);
      const target = cString(e.target);
      const cls = e.cls;
      if (cls !== undefined) {
        const desc = "&tsac_class_" + classNumber(st, cls);
        const rep = repOf(e.e);
        if (rep === "obj") return "tsac_check_obj(" + expr(st, e.e) + ", " + desc + ", " + target + ")";
        const checked = "tsac_check_instance(" + convert(expr(st, e.e), rep, "val") + ", " + mask + "u, " +
          arrType + ", " + desc + ", " + target + ")";
        return convert(checked, "val", rep);
      }
      const rep = repOf(e.e);
      if (rep === "arr") return "tsac_check_arr(" + expr(st, e.e) + ", " + arrType + ", " + target + ")";
      if (isNullableRep(rep)) {
        return "((" + cType(rep) + ")tsac_check_nptr(" + expr(st, e.e) + ", " + pointerTag(baseRep(rep)) +
          ", " +
          mask + "u, " + arrType + ", " + target + "))";
      }
      return "tsac_check_val(" + expr(st, e.e) + ", " + mask + "u, " + arrType + ", " + target + ")";
    }
    case "concat": {
      const lo = objectConversion(e.l);
      const ro = objectConversion(e.r);
      if (lo === undefined && ro === undefined) {
        const s = sequence(st, [e.l, e.r]);
        return withDecls(s.decls, "tsac_str_concat(" + (s.vals[0] ?? "") + ", " + (s.vals[1] ?? "") + ")");
      }
      // JavaScript evaluates both operands before it converts them, and converts the left one first
      const s = sequence(st, [lo === undefined ? e.l : lo, ro === undefined ? e.r : ro]);
      const a = temp(st);
      const b = temp(st);
      const av = s.vals[0] ?? "";
      const bv = s.vals[1] ?? "";
      return withDecls(
        s.decls + "TsString* " + a + " = " + (lo === undefined ? av : "tsac_str_from_obj(" + av + ")") +
          "; TsString* " + b + " = " + (ro === undefined ? bv : "tsac_str_from_obj(" + bv + ")") + "; ",
        "tsac_str_concat(" + a + ", " + b + ")",
      );
    }
    case "strlen":
    case "arrlen":
      return "((double)" + expr(st, e.e) + "->len)";
    case "strfn": {
      const s = sequence(st, e.args);
      return withDecls(s.decls, strFnName(e.fn) + "(" + s.vals.join(", ") + ")");
    }
    case "mapfn": {
      if (e.fn === "new") return mapFnName(e.fn) + "(" + (e.stringKeys ? "true" : "false") + ")";
      const s = sequence(st, e.args);
      const args: string[] = [];
      let i = 0;
      for (const v of s.vals) {
        args.push(i === 1 ? mapKey(e.stringKeys, v) : v);
        i += 1;
      }
      return withDecls(s.decls, mapFnName(e.fn) + "(" + args.join(", ") + ")");
    }
    case "arrlit": {
      // Elements are stored by separate statements, so they are evaluated in order
      const t = temp(st);
      let code = "({ TsArray* " + t + " = tsac_arr_new(" + e.elems.length + ", sizeof(" + cType(e.elem) +
        "), " + (hasPointers(e.elem) ? "true" : "false") + ", " + cString(e.elemType) + "); ";
      let i = 0;
      for (const x of e.elems) {
        code += elemRef(t, e.elem, "" + i) + " = " + elemStored(e.elem, expr(st, x)) + "; ";
        i += 1;
      }
      return code + t + "; })";
    }
    case "newarr":
      return "tsac_arr_new_holes(" + expr(st, e.len) + ", sizeof(" + cType(e.elem) + "), " +
        (hasPointers(e.elem) ? "true" : "false") + ", " + cString(e.elemType) + ")";
    case "index": {
      // The array is stored in a temporary so that it is evaluated once and before the index
      const arr = temp(st);
      let decl = "TsArray* " + arr + " = " + expr(st, e.arr) + "; ";
      const holey = e.elem === "val" || e.elem === "nbool" || e.elem === "nf64" || isNullableRep(e.elem);
      const ir = rangeOf(st.ranges, e.index);
      if (ir !== undefined && (holey || !e.checked)) {
        // An int32_t index names an element exactly when it is below the length as a uint32_t; a negative
        // index becomes at least 2^31, which is above any length
        const k = temp(st);
        decl += "int32_t " + k + " = " + intExpr(st, e.index) + "; ";
        const inside = "(uint32_t)" + k + " < " + arr + "->len";
        if (!holey) {
          const at = temp(st);
          return "({ " + decl + "int64_t " + at + " = " + inside + " ? " + k + " : -1; " +
            elemOrUndefined(arr, e.elem, at) + "; })";
        }
        const ref = elemRef(arr, e.elem, k);
        const fast = e.elem === "val"
          ? "tsac_unhole(" + ref + ")"
          : isNullableRep(e.elem)
          ? "tsac_unhole_ptr(" + ref + ")"
          : ref;
        const slow = "tsac_arr_get" + elemAccessSuffix(e.elem) + "_slow(" + arr + ", (double)" + k + ")";
        return "({ " + decl + elemLoaded(e.elem, "(" + inside + " ? " + fast + " : " + slow + ")") + "; })";
      }
      // An array whose element type includes undefined can have holes and properties that are not elements
      if (holey) {
        const read = "tsac_arr_get" + elemAccessSuffix(e.elem) + "(" + arr + ", " + expr(st, e.index) + ")";
        return "({ " + decl + elemLoaded(e.elem, read) + "; })";
      }
      if (e.checked) {
        const at = "tsac_arr_checked_index(" + arr + ", " + expr(st, e.index) + ")";
        return "({ " + decl + elemRef(arr, e.elem, at) + "; })";
      }
      const k = temp(st);
      return "({ " + decl + "int64_t " + k + " = tsac_arr_index(" + arr + ", " + expr(st, e.index) + "); " +
        elemOrUndefined(arr, e.elem, k) + "; })";
    }
    case "objlit": {
      // The values are evaluated in source order before the object is allocated
      const n = layoutNumber(st, e.layout);
      let code = "({ ";
      const vals: string[] = [];
      for (const init of e.inits) {
        const t = temp(st);
        code += cType(repOf(init.value)) + " " + t + " = " + expr(st, init.value) + "; ";
        vals.push(t);
      }
      const o = temp(st);
      code += "TsObj_" + n + "* " + o + " = (TsObj_" + n + "*)" + objNew(st, e.layout, e.stack) + "; ";
      let i = 0;
      for (const init of e.inits) {
        const f = e.layout.fields[init.field];
        if (f !== undefined) code += o + "->" + fieldName(f.name) + " = " + (vals[i] ?? "") + "; ";
        i += 1;
      }
      return code + "(TsObject*)" + o + "; })";
    }
    case "new": {
      // The properties stay uninitialized until the constructor assigns them; the checker rejects a read
      // before the assignment
      const s = sequence(st, e.args);
      const o = temp(st);
      let code = "({ " + s.decls + "TsObject* " + o + " = " + objNew(st, e.layout, e.stack) + "; ";
      const init = e.init;
      if (init !== undefined) code += init.cname + "(" + [o].concat(s.vals).join(", ") + "); ";
      return code + o + "; })";
    }
    case "prop": {
      const o = temp(st);
      // The members of a union of object types can store a property of a tagged type as a tagged value
      // or as a nullable pointer (see the checker's propertyOf)
      if (e.layout === undefined && e.rep === "val") {
        return "({ TsObject* " + o + " = " + expr(st, e.obj) + "; tsac_shape_read_val(" + o + ", " +
          propName(st, e.name) + "); })";
      }
      return "({ TsObject* " + o + " = " + expr(st, e.obj) + "; *" +
        fieldAddr(st, o, e.layout, e.name, e.rep) +
        "; })";
    }
    case "push": {
      const s = sequence(st, [e.arr, e.value]);
      return withDecls(s.decls, pushFn(e.elem) + "(" + (s.vals[0] ?? "") + ", " + (s.vals[1] ?? "") + ")");
    }
    case "arrfn": {
      const recv = e.args[0];
      if (e.fn === "pop" && recv !== undefined) {
        // tsac_arr_pop returns the position of the removed element, which stays in the data until a
        // push overwrites it
        const arr = temp(st);
        const k = temp(st);
        return "({ TsArray* " + arr + " = " + expr(st, recv) + "; int64_t " + k + " = tsac_arr_pop(" + arr +
          "); " + elemOrUndefined(arr, e.elem, k) + "; })";
      }
      const s = sequence(st, e.args);
      return withDecls(s.decls, arrFnName(e.fn, e.elem) + "(" + s.vals.join(", ") + ")");
    }
    case "cond":
      return "(" + expr(st, e.cond) + " ? " + expr(st, e.then) + " : " + expr(st, e.els) + ")";
    case "and":
      return "(" + expr(st, e.l) + " && " + expr(st, e.r) + ")";
    case "or":
      return "(" + expr(st, e.l) + " || " + expr(st, e.r) + ")";
    case "call": {
      const s = sequence(st, e.args);
      return withDecls(s.decls, e.fn.cname + "(" + s.vals.join(", ") + ")");
    }
    case "method": {
      const slot = e.fn.vslot;
      const recv = e.args[0];
      if (slot === undefined || recv === undefined) {
        throw new Error("a method call without a slot or a receiver");
      }
      // The receiver is evaluated once, before the arguments
      const r = temp(st);
      const s = sequence(st, e.args.slice(1));
      const types: string[] = [];
      const vals = [r].concat(s.vals);
      let i = 0;
      for (const p of slot.root.params) {
        const rep = repOfType(p.declared);
        types.push(cType(rep));
        // The method that runs declares fewer parameters than root and ignores the others
        if (i >= vals.length) vals.push(zeroValue(rep));
        i += 1;
      }
      const fnType = cType(repOfType(slot.root.ret)) + " (*)(" + types.join(", ") + ")";
      const callee = e.direct !== undefined
        ? e.direct.cname
        : "((" + fnType + ")" + r + "->shape->cls->vtable[" + slot.index + "])";
      return "({ TsObject* " + r + " = " + expr(st, recv) + "; " + s.decls + callee + "(" + vals.join(", ") +
        "); })";
    }
    case "math": {
      const s = sequence(st, e.args);
      return withDecls(s.decls, mathCall(e.fn, s.vals));
    }
    case "closure":
      return closure(st, e.fn, e.caps, e.body, e.stack);
    case "fcall": {
      // The function value is evaluated once, before the arguments
      const f = temp(st);
      const s = sequence(st, e.args);
      return "({ TsFunc* " + f + " = " + expr(st, e.f) + "; " + s.decls + "((" + fnPointerType(e.type) + ")" +
        f + "->fn)(" + [f].concat(s.vals).join(", ") + "); })";
    }
    case "foreach": {
      const a = temp(st);
      const f = temp(st);
      const n = temp(st);
      const k = temp(st);
      const value = e.type.params[0];
      const elem = value === undefined
        ? ""
        : convert(elemRead(a, e.elem, k), elemValueRep(e.elem), repOfType(value.type));
      const args = [f, elem, "(double)" + k, a].slice(0, e.type.params.length + 1);
      // A hole is not an element, and the callback is not called for it
      const hole = holeTest(elemRef(a, e.elem, k), e.elem);
      return "({ TsArray* " + a + " = " + expr(st, e.arr) + "; TsFunc* " + f + " = " + expr(st, e.f) +
        "; uint32_t " + n + " = " + a + "->len; for (uint32_t " + k + " = 0; " + k + " < " + n + "; " + k +
        "++) { if (" + k + " >= " + a + "->len" + hole + ") continue; ((" + fnPointerType(e.type) + ")" + f +
        "->fn)(" + args.join(", ") + "); } })";
    }
    case "inline":
      return inlineBody(st, e.params, e.args, e.body, e.rep);
    case "log": {
      // All arguments are evaluated before anything is printed
      let code = "({ ";
      const vals: string[] = [];
      for (const a of e.args) {
        const t = temp(st);
        code += cType(repOf(a)) + " " + t + " = " + expr(st, a) + "; ";
        vals.push(t);
      }
      let i = 0;
      for (const a of e.args) {
        if (i > 0) code += "tsac_log_sep(); ";
        const rep = repOf(a);
        const v = vals[i] ?? "";
        code += isNullableRep(rep)
          ? "tsac_log_val(" + convert(v, rep, "val") + "); "
          : "tsac_log_" + repName(rep) + "(" + v + "); ";
        i += 1;
      }
      return code + "tsac_log_end(); })";
    }
  }
}

// The C type of a pointer to the C function of a value of the function type
function fnPointerType(type: FnMember): string {
  const params = ["TsFunc*"];
  for (const p of type.params) params.push(cType(repOfType(p.type)));
  return cType(repOfType(type.ret)) + " (*)(" + params.join(", ") + ")";
}

// C struct holding the function pointer and the captured values of the function values of fn
function envStruct(fn: FuncSym): string {
  return "TsEnv_" + fn.cname;
}

// A new function value of the arrow function whose C function is fn. A function without captured values
// has one static function value.
function closure(st: EmitState, fn: FuncSym, caps: TExpr[], body: TStmt[], stack: boolean): string {
  const env = fn.env ?? [];
  let known = false;
  for (const a of st.arrows) {
    if (a.fn === fn) known = true;
  }
  if (!known) {
    st.arrows.push({ fn: fn, body: body });
    if (env.length === 0) {
      st.layoutDecls.push("static TsFunc tsac_fn_" + fn.cname + " = {(void (*)(void))" + fn.cname + "};");
    } else {
      let members = "";
      let i = 0;
      for (const v of env) {
        members += " " + varCType(v) + " c" + i + ";";
        i += 1;
      }
      st.layoutDecls.push("typedef struct { TsFunc base;" + members + " } " + envStruct(fn) + ";");
    }
  }
  if (env.length === 0) return "(&tsac_fn_" + fn.cname + ")";
  let pointers = false;
  for (const v of env) {
    if (v.cell || hasPointers(repOfType(v.declared))) pointers = true;
  }
  const t = temp(st);
  const struct = envStruct(fn);
  let code = "({ " + struct + "* " + t + " = (" + struct + "*)tsac_func_new(sizeof(" + struct +
    "), (void (*)(void))" + fn.cname + ", " + (pointers ? "true" : "false") + "); ";
  if (stack) {
    const v = slot(st, struct);
    code = "({ " + struct + "* " + t + " = &" + v + "; " + v + ".base.fn = (void (*)(void))" + fn.cname +
      "; ";
  }
  for (let i = 0; i < caps.length; i++) {
    const v = env[i];
    const c = caps[i];
    if (v === undefined || c === undefined) break;
    code += t + "->c" + i + " = " + (v.cell && c.k === "var" ? c.sym.cname : expr(st, c)) + "; ";
  }
  return code + "&" + t + "->base; })";
}

// A statement expression that declares the parameters, runs the body and gives the returned value. The
// statements of the body are emitted into a separate list of lines, which the expression then contains.
function inlineBody(st: EmitState, params: VarSym[], args: TExpr[], body: TStmt[], rep: Rep): string {
  let code = "({ ";
  for (let i = 0; i < params.length; i++) {
    const p = params[i];
    const a = args[i];
    if (p !== undefined && a !== undefined) code += declareExpr(st, p, a) + " ";
  }
  const v = rep === "void" ? "" : temp(st);
  if (v !== "") code += cType(rep) + " " + v + "; ";
  const label = "inl" + temp(st);
  const out = st.out;
  const indent = st.indent;
  const ret = st.inlineRet;
  st.out = [];
  st.indent = 0;
  st.inlineRet = { v: v, label: label };
  for (const s of body) stmt(st, s);
  code += st.out.join("\n") + "\n" + label + ": ; " + (v === "" ? "" : v + "; ") + "})";
  st.out = out;
  st.indent = indent;
  st.inlineRet = ret;
  return code;
}

function line(st: EmitState, text: string): void {
  st.out.push("  ".repeat(st.indent) + text);
}

function block(st: EmitState, body: TStmt[]): void {
  st.indent += 1;
  for (const s of body) stmt(st, s);
  st.indent -= 1;
}

function stmt(st: EmitState, s: TStmt): void {
  switch (s.k) {
    case "decl":
      line(st, declareExpr(st, s.sym, s.init));
      return;
    case "expr":
      line(st, "(void)" + expr(st, s.e) + ";");
      return;
    case "if":
      line(st, "if (" + expr(st, s.cond) + ") {");
      block(st, s.then);
      if (s.els.length > 0) {
        line(st, "} else {");
        block(st, s.els);
      }
      line(st, "}");
      return;
    case "while":
      line(st, "while (" + expr(st, s.cond) + ") {");
      block(st, s.body);
      line(st, "}");
      return;
    case "dowhile":
      // C's continue in a do statement also goes to the condition
      line(st, "do {");
      block(st, s.body);
      line(st, "} while (" + expr(st, s.cond) + ");");
      return;
    case "for": {
      line(st, "{");
      st.indent += 1;
      for (const i of s.init) stmt(st, i);
      const cond = s.cond === undefined ? "" : expr(st, s.cond);
      const update = s.update === undefined ? "" : "(void)" + expr(st, s.update);
      line(st, "for (; " + cond + "; " + update + ") {");
      block(st, s.body);
      line(st, "}");
      st.indent -= 1;
      line(st, "}");
      return;
    }
    case "forof": {
      const arr = temp(st);
      const index = temp(st);
      // The loop variable has the element type of the array
      const elem = elemRepOfType(s.sym.declared);
      line(st, "{");
      st.indent += 1;
      line(st, "TsArray* " + arr + " = " + expr(st, s.iter) + ";");
      line(st, "for (uint32_t " + index + " = 0; " + index + " < " + arr + "->len; " + index + "++) {");
      st.indent += 1;
      line(
        st,
        declare(s.sym, convert(elemRead(arr, elem, index), elemValueRep(elem), repOfType(s.sym.declared))),
      );
      for (const b of s.body) stmt(st, b);
      st.indent -= 1;
      line(st, "}");
      st.indent -= 1;
      line(st, "}");
      return;
    }
    case "mapforof": {
      const it = temp(st);
      const entry = temp(st);
      line(st, "{");
      st.indent += 1;
      line(st, "TsMapIter " + it + " = tsac_map_iter(" + expr(st, s.iter) + ");");
      line(st, "for (TsMapEntry* " + entry + "; (" + entry + " = tsac_map_next(&" + it + ")) != NULL;) {");
      st.indent += 1;
      const key = s.key;
      if (key !== undefined) {
        const rep = repOfType(key.declared);
        line(st, declare(key, entry + "->key." + (rep === "str" ? "str" : "num")));
      }
      const value = s.value;
      if (value !== undefined) {
        const rep = repOfType(value.declared);
        line(st, declare(value, entryValue(entry, rep)));
      }
      for (const b of s.body) stmt(st, b);
      st.indent -= 1;
      line(st, "}");
      st.indent -= 1;
      line(st, "}");
      return;
    }
    case "return": {
      const r = st.inlineRet;
      if (r === undefined) {
        line(st, s.e === undefined ? "return;" : "return " + expr(st, s.e) + ";");
      } else if (s.e === undefined) {
        line(st, "goto " + r.label + ";");
      } else {
        line(
          st,
          "{ " + (r.v === "" ? "(void)(" + expr(st, s.e) + ")" : r.v + " = " + expr(st, s.e)) + "; goto " +
            r.label + "; }",
        );
      }
      return;
    }
    case "throw":
      line(st, "tsac_throw_error(" + (s.message === undefined ? "NULL" : expr(st, s.message)) + ");");
      return;
    case "throwobj":
      line(st, "tsac_throw_object(" + expr(st, s.e) + ");");
      return;
    case "break":
      line(st, "break;");
      return;
    case "continue":
      line(st, "continue;");
      return;
    case "block":
      line(st, "{");
      block(st, s.body);
      line(st, "}");
      return;
    case "switch":
      switchStmt(st, s);
      return;
  }
}

// The number of the clause that control enters is computed first, so that the case expressions are
// compared in clause order whatever the position of the default clause; a C switch on that number
// keeps the fallthrough and break behavior. With no matching clause the number is -1.
function switchStmt(st: EmitState, s: TStmt & { k: "switch" }): void {
  const sel = temp(st);
  let dflt = -1;
  for (let i = 0; i < s.tests.length; i++) {
    if (s.tests[i] === undefined) dflt = i;
  }
  line(st, "{");
  st.indent += 1;
  line(st, declareExpr(st, s.sym, s.init));
  line(st, "int " + sel + " = " + dflt + ";");
  let first = true;
  for (let i = 0; i < s.tests.length; i++) {
    const test = s.tests[i];
    if (test === undefined) continue;
    line(st, (first ? "if (" : "else if (") + expr(st, test) + ") " + sel + " = " + i + ";");
    first = false;
  }
  line(st, "switch (" + sel + ") {");
  if (s.exhaustive) line(st, "default: tsac_unreachable();");
  for (let i = 0; i < s.bodies.length; i++) {
    // The braces give every label a statement, also when the body is empty
    line(st, "case " + i + ": {");
    block(st, s.bodies[i] ?? []);
    line(st, "}");
  }
  line(st, "}");
  st.indent -= 1;
  line(st, "}");
}

function intrinsicBody(st: EmitState, fn: FuncSym, code: TIntrinsic): void {
  st.indent += 1;
  const params: string[] = [];
  for (const p of fn.params) params.push(p.cname);
  switch (code.k) {
    case "runtime": {
      const call = code.fn + "(" + params.join(", ") + ")";
      line(st, fn.ret === undefined ? call + ";" : "return " + call + ";");
      break;
    }
    case "string":
      line(st, "return " + stringLiteral(st, code.value) + ";");
      break;
    case "command": {
      // The checker has verified that the layout has the properties code: number, stdout: string and
      // stderr: string
      const n = layoutNumber(st, code.layout);
      const struct = "TsObj_" + n;
      line(st, "TsCommandOutput r = tsac_sys_run_command(" + params.join(", ") + ");");
      line(st, struct + "* o = (" + struct + "*)" + objNew(st, code.layout, false) + ";");
      line(st, "o->" + fieldName("code") + " = r.code;");
      line(st, "o->" + fieldName("stdout") + " = r.out;");
      line(st, "o->" + fieldName("stderr") + " = r.err;");
      line(st, "return (TsObject*)o;");
      break;
    }
  }
  st.indent -= 1;
}

// A C value of the representation, passed for a parameter that the called function ignores and stored in
// a variable declared without an initializer, which is not read before it is assigned
function zeroValue(rep: Rep): string {
  if (rep === "f64") return "0";
  if (rep === "bool") return "false";
  if (rep === "val") return "TSAC_UNDEFINED";
  return "NULL";
}

// The C parameter that passes the value of p. The value of a cell variable is stored in its cell, and
// the value of an int32_t variable is converted from the double that callers pass, so that the C
// parameter types follow the declared types of the parameters, as the vtable slots require.
function paramName(st: EmitState, p: VarSym): string {
  return p.cell || isIntVar(st, p) ? "arg_" + p.cname : p.cname;
}

// Declares the cells of the parameters of fn that are cell variables and the int32_t variables of the
// parameters that hold only int32_t integers
function paramCells(st: EmitState, fn: FuncSym): void {
  for (const p of fn.params) {
    if (p.cell) line(st, declare(p, paramName(st, p)));
    if (isIntVar(st, p)) line(st, "int32_t " + p.cname + " = (int32_t)" + paramName(st, p) + ";");
  }
}

function fixedParams(st: EmitState, fn: FuncSym, body: TStmt[]): Map<string, boolean> {
  const out: Map<string, boolean> = new Map();
  for (const p of fn.params) {
    if (isIntVar(st, p)) out.set(p.cname, true);
  }
  for (const e of exprsOfStmts(body)) {
    if ((e.k === "assign" || e.k === "compound" || e.k === "update") && e.target.k === "var") {
      out.delete(e.target.sym.cname);
    }
  }
  return out;
}

function signature(st: EmitState, fn: FuncSym): string {
  const params: string[] = [];
  // The C function of an arrow function takes the function value, which holds the captured values
  if (fn.env !== undefined) params.push("TsFunc* self");
  for (const p of fn.params) params.push(cType(repOfType(p.declared)) + " " + paramName(st, p));
  // A method takes the parameters of the method that added its vtable slot
  const slot = fn.vslot;
  if (slot !== undefined) {
    for (let i = fn.params.length; i < slot.root.params.length; i++) {
      const p = slot.root.params[i];
      if (p !== undefined) params.push(cType(repOfType(p.declared)) + " unused" + i);
    }
  }
  return "static " + cType(repOfType(fn.ret)) + " " + fn.cname + "(" +
    (params.length === 0 ? "void" : params.join(", ")) + ")";
}

// The body of a C function is emitted into a separate list of lines, which endFrame appends after the
// opening line, so that the opening line can declare the frame variables that the body uses
function beginFrame(st: EmitState): string[] {
  const outer = st.out;
  st.out = [];
  return outer;
}

function endFrame(st: EmitState, outer: string[], header: string): void {
  const body = st.out;
  st.out = outer;
  line(st, header + " {" + (st.slots.length === 0 ? "" : " " + st.slots.join(" ")));
  st.slots = [];
  for (const l of body) st.out.push(l);
}

export function emitC(prog: TProgram): string {
  const st: EmitState = {
    out: [],
    indent: 0,
    nextTemp: 0,
    strings: new Map(),
    stringDecls: [],
    layouts: new Map(),
    classes: new Map(),
    layoutDecls: [],
    propNames: new Map(),
    arrows: [],
    arrowsDone: 0,
    inlineRet: undefined,
    slots: [],
    ranges: prog.ranges,
    fixedParams: new Map(),
  };
  // The garbage collector scans global variables, so the values they hold stay alive
  for (const g of prog.globals) line(st, "static " + cType(repOfType(g.declared)) + " " + g.cname + ";");
  for (const f of prog.funcs) {
    line(st, "");
    const outer = beginFrame(st);
    if (f.intrinsic !== undefined) {
      intrinsicBody(st, f.sym, f.intrinsic);
    } else {
      st.indent += 1;
      paramCells(st, f.sym);
      st.indent -= 1;
      st.fixedParams = fixedParams(st, f.sym, f.body);
      block(st, f.body);
      st.fixedParams = new Map();
    }
    endFrame(st, outer, signature(st, f.sym));
    line(st, "}");
  }
  line(st, "");
  const mainOuter = beginFrame(st);
  block(st, prog.main);
  endFrame(st, mainOuter, "void tsac_main(void)");
  line(st, "}");
  // Emitting the body of an arrow function can reach further arrow functions
  while (st.arrowsDone < st.arrows.length) {
    const a = st.arrows[st.arrowsDone];
    st.arrowsDone += 1;
    if (a === undefined) break;
    line(st, "");
    const arrowOuter = beginFrame(st);
    st.indent += 1;
    let i = 0;
    for (const v of a.fn.env ?? []) {
      line(st, varCType(v) + " " + v.cname + " = ((" + envStruct(a.fn) + "*)self)->c" + i + ";");
      i += 1;
    }
    paramCells(st, a.fn);
    st.indent -= 1;
    block(st, a.body);
    endFrame(st, arrowOuter, signature(st, a.fn));
    line(st, "}");
  }
  // String literals are collected while the code is emitted, so the header is assembled last
  let header = '// Generated by tsac\n#include "tsac.h"\n\n';
  for (const d of st.stringDecls) header += d + "\n";
  if (st.stringDecls.length > 0) header += "\n";
  if (st.propNames.size > 0) {
    const names: string[] = [];
    for (const [name, n] of st.propNames) names.push(n + " " + name);
    header += "// Property names in shapes: " + names.join(", ") + "\n";
  }
  // The vtables in the layout declarations refer to the functions
  for (const f of prog.funcs) header += signature(st, f.sym) + ";\n";
  for (const a of st.arrows) header += signature(st, a.fn) + ";\n";
  if (prog.funcs.length + st.arrows.length > 0) header += "\n";
  for (const d of st.layoutDecls) header += d + "\n";
  if (st.layoutDecls.length > 0) header += "\n";
  return header + st.out.join("\n") + "\n";
}
