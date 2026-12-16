import { rangeOf } from "./opt/range.ts";
import { childStmts, exprsOf, exprsOfStmts } from "./opt/walk.ts";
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
  SymFn,
  TExpr,
  TIntrinsic,
  TProgram,
  TStmt,
  VarSym,
} from "./tir.ts";

interface EmitState {
  ranges: Map<string, IntRange>;
  fixedParams: Map<string, boolean>;
  out: string[];
  indent: number;
  nextTemp: number;
  strings: Map<string, string>;
  stringDecls: string[];
  layouts: Map<string, number>;
  classes: Map<string, number>;
  layoutDecls: string[];
  propNames: Map<string, number>;
  arrows: { fn: FuncSym; body: TStmt[] }[];
  inlineRet: { v: string; label: string } | undefined;
  slots: string[];
  exits: Exit[];
  volatiles: Map<string, boolean>;
}

type Exit = { k: "loop" } | { k: "switch" } | { k: "try"; handler: string; finalizer: TStmt[] | undefined };

function cType(rep: Rep): string {
  if (isNullableRep(rep)) return cType(baseRep(rep));
  if (rep === "f64") return "double";
  if (rep === "bool") return "bool";
  if (rep === "str") return "TsString*";
  if (rep === "sym") return "TsSymbol*";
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
  return b === "str" || b === "sym" || b === "arr" || b === "obj" || b === "map" || b === "fn" || b === "val";
}

function repName(rep: Rep): string {
  if (rep === "f64") return "num";
  if (rep === "bool") return "bool";
  if (rep === "str") return "str";
  if (rep === "sym") return "sym";
  if (rep === "arr") return "arr";
  if (rep === "obj") return "obj";
  if (rep === "map") return "map";
  if (rep === "fn") return "fn";
  return "val";
}

function typeofRep(rep: Rep): string {
  if (rep === "f64") return "number";
  if (rep === "bool") return "boolean";
  if (rep === "str") return "string";
  if (rep === "sym") return "symbol";
  if (rep === "fn") return "function";
  return "object";
}

function typeofTags(name: string): string[] {
  if (name === "undefined") return ["ZELK_TAG_UNDEFINED"];
  if (name === "number") return ["ZELK_TAG_NUMBER"];
  if (name === "boolean") return ["ZELK_TAG_BOOLEAN"];
  if (name === "string") return ["ZELK_TAG_STRING"];
  if (name === "symbol") return ["ZELK_TAG_SYMBOL"];
  if (name === "object") return ["ZELK_TAG_ARRAY", "ZELK_TAG_OBJECT", "ZELK_TAG_MAP", "ZELK_TAG_NULL"];
  if (name === "function") return ["ZELK_TAG_FUNCTION"];
  return [];
}

function after(st: EmitState, e: TExpr, value: string): string {
  if (!hasSideEffect(e)) return value;
  return "((void)" + expr(st, e) + ", " + value + ")";
}

function pointerTag(rep: Rep): string {
  if (rep === "str") return "ZELK_TAG_STRING";
  if (rep === "obj") return "ZELK_TAG_OBJECT";
  if (rep === "map") return "ZELK_TAG_MAP";
  if (rep === "fn") return "ZELK_TAG_FUNCTION";
  return "ZELK_TAG_ARRAY";
}

function convert(code: string, from: Rep, to: Rep): string {
  if (from === to) return code;
  if (to === "val") {
    if (isNullableRep(from)) return "zelk_box_nptr(" + code + ", " + pointerTag(baseRep(from)) + ")";
    return "zelk_box_" + repName(from) + "(" + code + ")";
  }
  if (from === "val") {
    if (isNullableRep(to)) return "((" + cType(to) + ")zelk_unbox_nptr(" + code + "))";
    return code + ".u." + payload(to);
  }
  return code;
}

function payload(rep: Rep): string {
  if (rep === "f64") return "num";
  if (rep === "bool") return "boolean";
  if (rep === "str") return "str";
  if (rep === "sym") return "sym";
  if (rep === "obj") return "obj";
  if (rep === "map") return "map";
  if (rep === "fn") return "fn";
  return "arr";
}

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

function fieldName(name: string): string {
  if (name.slice(0, 1) === "#") return "q_" + name.slice(1);
  if (name.slice(0, 1) === "[") return "r_" + name.slice(1, -1);
  return "p_" + name;
}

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
  let fields = "NULL";
  if (entries.length > 0) {
    st.layoutDecls.push(
      "static const TsShapeField zelk_shape_" + n + "_fields[] = {" + entries.join(", ") + "};",
    );
    fields = "zelk_shape_" + n + "_fields";
  }
  const cls = layout.cls === undefined ? "NULL" : "&zelk_class_" + classNumber(st, layout.cls);
  st.layoutDecls.push(
    "static const TsShape zelk_shape_" + n + " = {" + layout.fields.length + ", " + fields + ", " + cls +
      "};",
  );
  return n;
}

function classNumber(st: EmitState, cls: ClassDesc): number {
  const known = st.classes.get(cls.layout.id);
  if (known !== undefined) return known;
  const base = cls.base === undefined ? "NULL" : "&zelk_class_" + classNumber(st, cls.base);
  const n = st.classes.size;
  st.classes.set(cls.layout.id, n);
  let vtable = "NULL";
  if (cls.vtable.length > 0) {
    const entries: string[] = [];
    for (const fn of cls.vtable) entries.push("(void (*)(void))" + fn.cname);
    st.layoutDecls.push("static void (*const zelk_vtable_" + n + "[])(void) = {" + entries.join(", ") + "};");
    vtable = "zelk_vtable_" + n;
  }
  const ts = cls.toString;
  const toString = ts === undefined ? "NULL" : "(TsString * (*)(TsObject *))" + ts.cname;
  st.layoutDecls.push(
    "static const TsClass zelk_class_" + n + " = {" + cString(cls.name) + ", " + base + ", " + vtable + ", " +
      toString + "};",
  );
  return n;
}

function fieldPath(layout: Layout, name: string): string {
  const base = layout.cls === undefined ? undefined : layout.cls.base;
  if (base !== undefined && hasField(base.layout, name)) return "base." + fieldPath(base.layout, name);
  return fieldName(name);
}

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

function layoutHasPointers(layout: Layout): boolean {
  for (const f of layout.fields) {
    if (hasPointers(f.rep)) return true;
  }
  return false;
}

function fieldAddr(st: EmitState, obj: string, layout: Layout | undefined, name: string, rep: Rep): string {
  const ct = cType(rep);
  const lookup = "(" + ct + "*)((char*)" + obj + " + zelk_shape_offset(" + obj + "->shape, " +
    propName(st, name) + "))";
  if (layout === undefined) return lookup;
  const cls = layout.cls;
  if (cls !== undefined) {
    return "&((TsObj_" + layoutNumber(st, declaringLayout(cls, name)) + "*)" + obj + ")->" + fieldName(name);
  }
  const n = layoutNumber(st, layout);
  return "(" + obj + "->shape == &zelk_shape_" + n + " ? &((TsObj_" + n + "*)" + obj + ")->" +
    fieldName(name) + " : " + lookup + ")";
}

function varRef(sym: VarSym): string {
  return sym.cell ? "(*" + sym.cname + ")" : sym.cname;
}

function isIntVar(st: EmitState, sym: VarSym): boolean {
  return !sym.cell && !sym.global && st.ranges.has(sym.cname);
}

function declareExpr(st: EmitState, sym: VarSym, init: TExpr | undefined): string {
  if (isIntVar(st, sym)) {
    const value = init === undefined ? "0" : intExpr(st, init);
    return "int32_t" + volatile(st, sym) + " " + sym.cname + " = " + value + ";";
  }
  return declare(st, sym, init === undefined ? zeroValue(repOfType(sym.declared)) : expr(st, init));
}

// The qualifier follows the type, so that a pointer itself is volatile.
function volatile(st: EmitState, sym: VarSym): string {
  return st.volatiles.has(sym.cname) ? " volatile" : "";
}

function isIntOp(op: string): boolean {
  return op === "+" || op === "-" || op === "*" || op === "%" || op === "&" || op === "|" || op === "^";
}

function intLiteral(v: number): string {
  if (v === -2147483648) return "(-2147483647 - 1)";
  return v < 0 ? "(" + v + ")" : "" + v;
}

function intExpr(st: EmitState, e: TExpr): string {
  if (e.k === "num" && rangeOf(st.ranges, e) !== undefined) return intLiteral(e.v);
  if (e.k === "var" && isIntVar(st, e.sym)) return e.sym.cname;
  if (e.k === "arith" && isIntOp(e.op) && rangeOf(st.ranges, e) !== undefined) {
    return intBinary(st, e.op, e.l, e.r);
  }
  return "((int32_t)" + expr(st, e) + ")";
}

function int32Of(st: EmitState, e: TExpr): string {
  return rangeOf(st.ranges, e) !== undefined ? intExpr(st, e) : "zelk_to_int32(" + expr(st, e) + ")";
}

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

function varCType(sym: VarSym): string {
  return cType(repOfType(sym.declared)) + (sym.cell ? "*" : "");
}

function declare(st: EmitState, sym: VarSym, init: string): string {
  if (sym.global) return sym.cname + " = " + init + ";";
  const rep = repOfType(sym.declared);
  if (!sym.cell) return cType(rep) + volatile(st, sym) + " " + sym.cname + " = " + init + ";";
  return varCType(sym) + " " + sym.cname + " = zelk_cell_new(sizeof(" + cType(rep) + "), " +
    (hasPointers(rep) ? "true" : "false") + "); *" + sym.cname + " = " + init + ";";
}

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

function objectConversion(e: TExpr): TExpr | undefined {
  return e.k === "tostr" && repOf(e.e) === "obj" ? e.e : undefined;
}

function withDecls(decls: string, e: string): string {
  if (decls.length === 0) return e;
  return "({ " + decls + e + "; })";
}

function elemRef(arr: string, elem: Rep, index: string): string {
  return "ZELK_ARR_DATA(" + arr + ", " + cType(elem) + ")[" + index + "]";
}

function elemRead(arr: string, elem: Rep, index: string): string {
  const read = elemRef(arr, elem, index);
  if (elem === "val") return "zelk_unhole(" + read + ")";
  if (isNullableRep(elem)) return "((" + cType(elem) + ")zelk_unhole_ptr(" + read + "))";
  return elemLoaded(elem, read);
}

function elemOrUndefined(arr: string, elem: Rep, k: string): string {
  const rep = orUndefinedRep(elem);
  const undef = rep === "val" ? "ZELK_UNDEFINED" : "NULL";
  return k + " < 0 ? " + undef + " : " + convert(elemRead(arr, elem, k), elemValueRep(elem), rep);
}

function elemStored(elem: Rep, value: string): string {
  return elem === "nbool" || elem === "nf64" ? "zelk_" + elem + "_from_val(" + value + ")" : value;
}

function holeTest(ref: string, elem: Rep): string {
  if (elem === "val") return " || " + ref + ".tag == ZELK_TAG_HOLE";
  if (elem === "nbool") return " || " + ref + " == ZELK_NBOOL_HOLE";
  if (elem === "nf64") return " || zelk_nf64_is_hole(" + ref + ")";
  return isNullableRep(elem) ? " || " + ref + " == ZELK_HOLE_PTR" : "";
}

function elemLoaded(elem: Rep, read: string): string {
  if (elem === "nbool" || elem === "nf64") return "zelk_" + elem + "_to_val(" + read + ")";
  return isNullableRep(elem) ? "(" + cType(elem) + ")" + read : read;
}

function elemAccessSuffix(elem: Rep): string {
  if (elem === "nbool" || elem === "nf64") return "_" + elem;
  return isNullableRep(elem) ? "_ptr" : "";
}

function objNew(st: EmitState, layout: Layout, stack: boolean): string {
  const n = layoutNumber(st, layout);
  if (stack) {
    const v = slot(st, "TsObj_" + n);
    return "(" + v + " = (TsObj_" + n + "){&zelk_shape_" + n + "}, (TsObject*)&" + v + ")";
  }
  return "zelk_obj_new(sizeof(TsObj_" + n + "), &zelk_shape_" + n + ", " +
    (layoutHasPointers(layout) ? "true" : "false") + ")";
}

function slot(st: EmitState, ctype: string): string {
  const v = temp(st);
  st.slots.push(ctype + " " + v + ";");
  return v;
}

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
  if (op === undefined) return "zelk_str_concat(" + l + ", " + r + ")";
  return arith(op, l, r);
}

function symFnName(fn: SymFn): string {
  return "zelk_sym_" + (fn === "for" ? "for" : fn);
}

function strFnName(fn: StrFn): string {
  switch (fn) {
    case "charCodeAt":
      return "zelk_str_char_code_at";
    case "parseInt":
      return "zelk_parse_int";
    case "isNaN":
      return "zelk_is_nan";
    case "encodeURI":
      return "zelk_encode_uri";
    case "encodeURIComponent":
      return "zelk_encode_uri_component";
    case "decodeURI":
      return "zelk_decode_uri";
    case "decodeURIComponent":
      return "zelk_decode_uri_component";
    case "charAt":
      return "zelk_str_char_at";
    case "element":
      return "zelk_str_element";
    case "slice":
      return "zelk_str_slice";
    case "substring":
      return "zelk_str_substring";
    case "startsWith":
      return "zelk_str_starts_with";
    case "includes":
      return "zelk_str_includes";
    case "indexOf":
      return "zelk_str_index_of";
    case "repeat":
      return "zelk_str_repeat";
    case "fromCharCode":
      return "zelk_str_from_char_code";
    case "join":
      return "zelk_arr_join";
  }
}

function mapFnName(fn: MapFn): string {
  switch (fn) {
    case "new":
      return "zelk_map_new";
    case "copy":
      return "zelk_map_copy";
    case "get":
      return "zelk_map_get";
    case "fromarr":
      return "zelk_set_from_arr";
    case "fromstr":
      return "zelk_set_from_str";
    case "toarr":
      return "zelk_set_to_arr";
    case "set":
      return "zelk_map_set";
    case "has":
      return "zelk_map_has";
    case "delete":
      return "zelk_map_delete";
    case "size":
      return "zelk_map_size";
  }
}

function mapKey(stringKeys: boolean, key: string): string {
  return "(TsMapKey){." + (stringKeys ? "str" : "num") + " = " + key + "}";
}

function entryValue(entry: string, rep: Rep): string {
  return convert(entry + "->value", "val", rep);
}

function arrStoreSuffix(rep: Rep): string {
  return rep === "f64" || rep === "bool" || rep === "val" || rep === "nbool" || rep === "nf64" ? rep : "ptr";
}

function arrFnName(fn: ArrFn, elem: Rep): string {
  if (fn === "includes") return elem === "str" ? "zelk_arr_includes_str" : "zelk_arr_includes_f64";
  if (fn === "fill") return "zelk_arr_fill_" + arrStoreSuffix(elem);
  if (fn === "fillholes") return "zelk_arr_fill_holes";
  if (fn === "pushall") return "zelk_arr_push_all";
  return "zelk_arr_pop";
}

function mathCall(fn: MathFn, args: string[]): string {
  if (fn === "max" || fn === "min") {
    if (args.length === 0) return fn === "max" ? "(-INFINITY)" : "INFINITY";
    let acc = args[0] ?? "";
    for (let i = 1; i < args.length; i++) acc = "zelk_math_" + fn + "(" + acc + ", " + (args[i] ?? "") + ")";
    return acc;
  }
  const arg = args[0] ?? "";
  if (fn === "abs") return "fabs(" + arg + ")";
  if (fn === "round") return "zelk_math_round(" + arg + ")";
  return fn + "(" + arg + ")";
}

function truthyKindTest(kind: string, v: string): string {
  if (kind === "bool") return "(" + v + ".tag == ZELK_TAG_BOOLEAN && " + v + ".u.boolean)";
  if (kind === "num") {
    const n = v + ".u.num";
    return "(" + v + ".tag == ZELK_TAG_NUMBER && " + n + " == " + n + " && " + n + " != 0)";
  }
  if (kind === "str") return "(" + v + ".tag == ZELK_TAG_STRING && " + v + ".u.str->len != 0)";
  if (kind === "sym") return "(" + v + ".tag == ZELK_TAG_SYMBOL)";
  if (kind === "arr") return "(" + v + ".tag == ZELK_TAG_ARRAY)";
  if (kind === "obj") return "(" + v + ".tag == ZELK_TAG_OBJECT)";
  if (kind === "map") return "(" + v + ".tag == ZELK_TAG_MAP)";
  return "(" + v + ".tag == ZELK_TAG_FUNCTION)";
}

function truthyTest(rep: Rep, v: string, kinds: string[] | undefined): string {
  if (rep === "bool") return v;
  if (rep === "f64") return "(" + v + " == " + v + " && " + v + " != 0)";
  if (rep === "str") return "(" + v + "->len != 0)";
  if (rep === "val") {
    if (kinds === undefined) return "zelk_truthy(" + v + ")";
    const tests: string[] = [];
    for (const kind of kinds) tests.push(truthyKindTest(kind, v));
    return tests.length === 0 ? "((void)" + v + ", false)" : "(" + tests.join(" || ") + ")";
  }
  if (isNullableRep(rep)) {
    return rep === "nstr" ? "(ZELK_IS_PTR(" + v + ") && " + v + "->len != 0)" : "ZELK_IS_PTR(" + v + ")";
  }
  return "((void)" + v + ", true)";
}

function arith(op: string, l: string, r: string): string {
  if (op === "%") return "fmod(" + l + ", " + r + ")";
  if (op === "&" || op === "|" || op === "^") {
    return "((double)(zelk_to_int32(" + l + ") " + op + " zelk_to_int32(" + r + ")))";
  }
  const count = "(zelk_to_uint32(" + r + ") & 31)";
  if (op === "<<") return "((double)(int32_t)((uint32_t)zelk_to_int32(" + l + ") << " + count + "))";
  if (op === ">>") return "((double)(zelk_to_int32(" + l + ") >> " + count + "))";
  if (op === ">>>") return "((double)(zelk_to_uint32(" + l + ") >> " + count + "))";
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
      return "ZELK_UNDEFINED";
    case "null":
      return "ZELK_NULL";
    case "var":
      if (st.fixedParams.has(e.sym.cname)) return paramName(st, e.sym);
      return isIntVar(st, e.sym) ? "((double)" + e.sym.cname + ")" : varRef(e.sym);
    case "assign": {
      const target = e.target;
      if (target.k === "var" && isIntVar(st, target.sym)) {
        const v = target.sym.cname;
        if (!hasSideEffect(e.value)) return "((double)(" + v + " = " + intExpr(st, e.value) + "))";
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
          const set = "zelk_arr_set" + elemAccessSuffix(elem);
          if (intIndex) {
            code += "if ((uint32_t)" + i + " < " + a + "->len) " + elemRef(a, elem, i) + " = " + stored +
              "; else " +
              set + "_slow(" + a + ", (double)" + i + ", " + stored + tag + "); ";
          } else {
            code += set + "(" + a + ", " + i + ", " + stored + tag + "); ";
          }
        } else {
          code += "double " + v + " = " + expr(st, e.value) + "; zelk_arr_set_length(" + a + ", " + v + "); ";
        }
        return code + v + "; })";
      }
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
      return "((double)~zelk_to_int32(" + expr(st, e.e) + "))";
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
        if (e.op === "===") return withDecls(s.decls, "zelk_str_eq(" + l + ", " + r + ")");
        if (e.op === "!==") return withDecls(s.decls, "(!zelk_str_eq(" + l + ", " + r + "))");
        return withDecls(s.decls, "(zelk_str_compare(" + l + ", " + r + ") " + e.op + " 0)");
      }
      if (e.rep === "nstr") {
        const a = temp(st);
        const b = temp(st);
        const strs = "ZELK_IS_PTR(" + a + ") && ZELK_IS_PTR(" + b + ")";
        const eq = "(" + a + " == " + b + " || (" + strs + " && zelk_str_eq(" + a + ", " + b + ")))";
        return withDecls(
          s.decls,
          "({ TsString* " + a + " = " + l + "; TsString* " + b + " = " + r + "; " +
            (e.op === "===" ? eq : "!" + eq) +
            "; })",
        );
      }
      if (e.rep === "val") {
        if (e.op === "===") return withDecls(s.decls, "zelk_val_eq(" + l + ", " + r + ")");
        return withDecls(s.decls, "(!zelk_val_eq(" + l + ", " + r + "))");
      }
      const op = e.op === "===" ? "==" : e.op === "!==" ? "!=" : e.op;
      return withDecls(s.decls, "(" + l + " " + op + " " + r + ")");
    }
    case "isundef":
    case "isnull": {
      const tag = e.k === "isundef" ? "ZELK_TAG_UNDEFINED" : "ZELK_TAG_NULL";
      const rep = repOf(e.e);
      if (rep === "val") return "(" + expr(st, e.e) + ".tag == " + tag + ")";
      if (isNullableRep(rep)) {
        return "(" + expr(st, e.e) + " == " + (e.k === "isundef" ? "NULL" : "ZELK_NULL_PTR") + ")";
      }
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
        ? t + ".tag == ZELK_TAG_UNDEFINED || " + t + ".tag == ZELK_TAG_NULL"
        : "!ZELK_IS_PTR(" + t + ")";
      return "({ " + cType(rep) + " " + t + " = " + expr(st, e.l) + "; " + nullish + " ? " + expr(st, e.r) +
        " : " + convert(t, rep, e.rep) + "; })";
    }
    case "tostr": {
      const rep = repOf(e.e);
      if (isNullableRep(rep)) return "zelk_str_from_val(" + convert(expr(st, e.e), rep, "val") + ")";
      return "zelk_str_from_" + repName(rep) + "(" + expr(st, e.e) + ")";
    }
    case "typeof": {
      const rep = repOf(e.e);
      if (rep === "val" || isNullableRep(rep)) {
        return "zelk_typeof(" + convert(expr(st, e.e), rep, "val") + ")";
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
    case "isarray": {
      const rep = repOf(e.e);
      if (rep === "arr") return after(st, e.e, "true");
      if (rep === "narr") return "ZELK_IS_PTR(" + expr(st, e.e) + ")";
      if (rep === "val") return "(" + expr(st, e.e) + ".tag == ZELK_TAG_ARRAY)";
      return after(st, e.e, "false");
    }
    case "instanceof": {
      const rep = repOf(e.e);
      const desc = "&zelk_class_" + classNumber(st, e.cls);
      if (rep === "obj" || rep === "nobj") return "zelk_instance_of(" + expr(st, e.e) + ", " + desc + ")";
      if (rep === "val") return "zelk_val_instance_of(" + expr(st, e.e) + ", " + desc + ")";
      return after(st, e.e, "false");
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
      const rep = repOf(e.e);
      if (cls !== undefined) {
        const desc = "&zelk_class_" + classNumber(st, cls);
        if (rep === "obj") return "zelk_check_obj(" + expr(st, e.e) + ", " + desc + ", " + target + ")";
        const checked = "zelk_check_instance(" + convert(expr(st, e.e), rep, "val") + ", " + mask + "u, " +
          arrType + ", " + desc + ", " + target + ")";
        return convert(checked, "val", rep);
      }
      if (rep === "arr") return "zelk_check_arr(" + expr(st, e.e) + ", " + arrType + ", " + target + ")";
      if (isNullableRep(rep)) {
        return "((" + cType(rep) + ")zelk_check_nptr(" + expr(st, e.e) + ", " + pointerTag(baseRep(rep)) +
          ", " +
          mask + "u, " + arrType + ", " + target + "))";
      }
      return "zelk_check_val(" + expr(st, e.e) + ", " + mask + "u, " + arrType + ", " + target + ")";
    }
    case "concat": {
      const lo = objectConversion(e.l);
      const ro = objectConversion(e.r);
      if (lo === undefined && ro === undefined) {
        const s = sequence(st, [e.l, e.r]);
        return withDecls(s.decls, "zelk_str_concat(" + (s.vals[0] ?? "") + ", " + (s.vals[1] ?? "") + ")");
      }
      const s = sequence(st, [lo === undefined ? e.l : lo, ro === undefined ? e.r : ro]);
      const a = temp(st);
      const b = temp(st);
      const av = s.vals[0] ?? "";
      const bv = s.vals[1] ?? "";
      return withDecls(
        s.decls + "TsString* " + a + " = " + (lo === undefined ? av : "zelk_str_from_obj(" + av + ")") +
          "; TsString* " + b + " = " + (ro === undefined ? bv : "zelk_str_from_obj(" + bv + ")") + "; ",
        "zelk_str_concat(" + a + ", " + b + ")",
      );
    }
    case "strlen":
    case "arrlen":
      return "((double)" + expr(st, e.e) + "->len)";
    case "strfn": {
      const s = sequence(st, e.args);
      return withDecls(s.decls, strFnName(e.fn) + "(" + s.vals.join(", ") + ")");
    }
    case "symfn": {
      const s = sequence(st, e.args);
      return withDecls(s.decls, symFnName(e.fn) + "(" + s.vals.join(", ") + ")");
    }
    case "mapfn": {
      if (e.fn === "new") return mapFnName(e.fn) + "(" + (e.stringKeys ? "true" : "false") + ")";
      const s = sequence(st, e.args);
      if (e.fn === "fromarr") {
        return withDecls(
          s.decls,
          mapFnName(e.fn) + "(" + s.vals[0] + ", " + (e.stringKeys ? "true" : "false") + ")",
        );
      }
      const args: string[] = [];
      let i = 0;
      for (const v of s.vals) {
        args.push(i === 1 ? mapKey(e.stringKeys, v) : v);
        i += 1;
      }
      return withDecls(s.decls, mapFnName(e.fn) + "(" + args.join(", ") + ")");
    }
    case "arrlit": {
      const t = temp(st);
      let code = "({ TsArray* " + t + " = zelk_arr_new(" + e.elems.length + ", sizeof(" + cType(e.elem) +
        "), " + (hasPointers(e.elem) ? "true" : "false") + ", " + cString(e.elemType) + "); ";
      if (e.tuple) code += t + "->tuple = true; ";
      let i = 0;
      for (const x of e.elems) {
        code += elemRef(t, e.elem, "" + i) + " = " + elemStored(e.elem, expr(st, x)) + "; ";
        i += 1;
      }
      return code + t + "; })";
    }
    case "newarr":
      return "zelk_arr_new_holes(" + expr(st, e.len) + ", sizeof(" + cType(e.elem) + "), " +
        (hasPointers(e.elem) ? "true" : "false") + ", " + cString(e.elemType) + ")";
    case "index": {
      const arr = temp(st);
      let decl = "TsArray* " + arr + " = " + expr(st, e.arr) + "; ";
      const holey = e.elem === "val" || e.elem === "nbool" || e.elem === "nf64" || isNullableRep(e.elem);
      const ir = rangeOf(st.ranges, e.index);
      if (ir !== undefined && (holey || !e.checked)) {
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
          ? "zelk_unhole(" + ref + ")"
          : isNullableRep(e.elem)
          ? "zelk_unhole_ptr(" + ref + ")"
          : ref;
        const slow = "zelk_arr_get" + elemAccessSuffix(e.elem) + "_slow(" + arr + ", (double)" + k + ")";
        return "({ " + decl + elemLoaded(e.elem, "(" + inside + " ? " + fast + " : " + slow + ")") + "; })";
      }
      if (holey) {
        const read = "zelk_arr_get" + elemAccessSuffix(e.elem) + "(" + arr + ", " + expr(st, e.index) + ")";
        return "({ " + decl + elemLoaded(e.elem, read) + "; })";
      }
      if (e.checked) {
        const at = "zelk_arr_checked_index(" + arr + ", " + expr(st, e.index) + ")";
        return "({ " + decl + elemRef(arr, e.elem, at) + "; })";
      }
      const k = temp(st);
      return "({ " + decl + "int64_t " + k + " = zelk_arr_index(" + arr + ", " + expr(st, e.index) + "); " +
        elemOrUndefined(arr, e.elem, k) + "; })";
    }
    case "objlit": {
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
      const s = sequence(st, e.args);
      const o = temp(st);
      let code = "({ " + s.decls + "TsObject* " + o + " = " + objNew(st, e.layout, e.stack) + "; ";
      const init = e.init;
      if (init !== undefined) code += init.cname + "(" + [o].concat(s.vals).join(", ") + "); ";
      return code + o + "; })";
    }
    case "prop": {
      const o = temp(st);
      if (e.layout === undefined && e.rep === "val") {
        return "({ TsObject* " + o + " = " + expr(st, e.obj) + "; zelk_shape_read_val(" + o + ", " +
          propName(st, e.name) + "); })";
      }
      return "({ TsObject* " + o + " = " + expr(st, e.obj) + "; *" +
        fieldAddr(st, o, e.layout, e.name, e.rep) +
        "; })";
    }
    case "push": {
      const s = sequence(st, [e.arr, e.value]);
      const fn = "zelk_arr_push_" + arrStoreSuffix(e.elem);
      return withDecls(s.decls, fn + "(" + (s.vals[0] ?? "") + ", " + (s.vals[1] ?? "") + ")");
    }
    case "arrfn": {
      const recv = e.args[0];
      if (e.fn === "pop" && recv !== undefined) {
        const arr = temp(st);
        const k = temp(st);
        return "({ TsArray* " + arr + " = " + expr(st, recv) + "; int64_t " + k + " = zelk_arr_pop(" + arr +
          "); " + elemOrUndefined(arr, e.elem, k) + "; })";
      }
      const s = sequence(st, e.args);
      return withDecls(s.decls, arrFnName(e.fn, e.elem) + "(" + s.vals.join(", ") + ")");
    }
    case "arrcopy": {
      const s = sequence(st, e.args);
      return withDecls(
        s.decls,
        "zelk_arr_" + e.fn + "(" + s.vals.concat([cString(e.elemType)]).join(", ") + ")",
      );
    }
    case "cond":
      if (e.rep === "void") {
        return "(" + expr(st, e.cond) + " ? (void)" + expr(st, e.then) + " : (void)" + expr(st, e.els) + ")";
      }
      return "(" + expr(st, e.cond) + " ? " + expr(st, e.then) + " : " + expr(st, e.els) + ")";
    case "let":
      return "({ " + declare(st, e.sym, expr(st, e.init)) + " " + expr(st, e.body) + "; })";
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
      const r = temp(st);
      const s = sequence(st, e.args.slice(1));
      const types: string[] = [];
      const vals = [r].concat(s.vals);
      let i = 0;
      for (const p of slot.root.params) {
        const rep = repOfType(p.declared);
        types.push(cType(rep));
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
      const hole = holeTest(elemRef(a, e.elem, k), e.elem);
      return "({ TsArray* " + a + " = " + expr(st, e.arr) + "; TsFunc* " + f + " = " + expr(st, e.f) +
        "; uint32_t " + n + " = " + a + "->len; for (uint32_t " + k + " = 0; " + k + " < " + n + "; " + k +
        "++) { if (" + k + " >= " + a + "->len" + hole + ") continue; ((" + fnPointerType(e.type) + ")" + f +
        "->fn)(" + args.join(", ") + "); } })";
    }
    case "inline":
      return inlineBody(st, e.params, e.args, e.body, e.rep);
    case "log": {
      let code = "({ ";
      const vals: string[] = [];
      for (const a of e.args) {
        const t = temp(st);
        code += cType(repOf(a)) + " " + t + " = " + expr(st, a) + "; ";
        vals.push(t);
      }
      let i = 0;
      for (const a of e.args) {
        if (i > 0) code += "zelk_log_sep(); ";
        const rep = repOf(a);
        const v = vals[i] ?? "";
        code += isNullableRep(rep)
          ? "zelk_log_val(" + convert(v, rep, "val") + "); "
          : "zelk_log_" + repName(rep) + "(" + v + "); ";
        i += 1;
      }
      return code + "zelk_log_end(); })";
    }
  }
}

function fnPointerType(type: FnMember): string {
  const params = ["TsFunc*"];
  for (const p of type.params) params.push(cType(repOfType(p.type)));
  return cType(repOfType(type.ret)) + " (*)(" + params.join(", ") + ")";
}

function envStruct(fn: FuncSym): string {
  return "TsEnv_" + fn.cname;
}

function closure(st: EmitState, fn: FuncSym, caps: TExpr[], body: TStmt[], stack: boolean): string {
  const env = fn.env ?? [];
  let known = false;
  for (const a of st.arrows) {
    if (a.fn === fn) known = true;
  }
  if (!known) {
    st.arrows.push({ fn: fn, body: body });
    if (env.length === 0) {
      st.layoutDecls.push("static TsFunc zelk_fn_" + fn.cname + " = {(void (*)(void))" + fn.cname + "};");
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
  if (env.length === 0) return "(&zelk_fn_" + fn.cname + ")";
  let pointers = false;
  for (const v of env) {
    if (v.cell || hasPointers(repOfType(v.declared))) pointers = true;
  }
  const t = temp(st);
  const struct = envStruct(fn);
  let code = "({ " + struct + "* " + t + " = (" + struct + "*)zelk_func_new(sizeof(" + struct +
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
  const exits = st.exits;
  st.out = [];
  st.indent = 0;
  st.inlineRet = { v: v, label: label };
  st.exits = [];
  for (const s of body) stmt(st, s);
  code += st.out.join("\n") + "\n" + label + ": ; " + (v === "" ? "" : v + "; ") + "})";
  st.out = out;
  st.indent = indent;
  st.inlineRet = ret;
  st.exits = exits;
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

function exitBlock(st: EmitState, exit: Exit, body: TStmt[]): void {
  st.exits.push(exit);
  block(st, body);
  st.exits.pop();
}

function leaveTries(st: EmitState, depth: number): void {
  const exits = st.exits;
  for (let i = exits.length - 1; i >= depth; i--) {
    const x = exits[i];
    if (x === undefined || x.k !== "try") continue;
    line(st, "zelk_handler = " + x.handler + ".prev;");
    const fin = x.finalizer;
    if (fin === undefined) continue;
    st.exits = exits.slice(0, i);
    line(st, "{");
    block(st, fin);
    line(st, "}");
  }
  st.exits = exits;
}

function leavesTry(st: EmitState, depth: number): boolean {
  for (let i = depth; i < st.exits.length; i++) {
    const x = st.exits[i];
    if (x !== undefined && x.k === "try") return true;
  }
  return false;
}

function jumpTarget(st: EmitState, isBreak: boolean): number {
  for (let i = st.exits.length - 1; i >= 0; i--) {
    const x = st.exits[i];
    if (x !== undefined && (x.k === "loop" || (isBreak && x.k === "switch"))) return i;
  }
  return -1;
}

function tryStmt(st: EmitState, s: TStmt & { k: "try" }): void {
  const h = s.handler;
  const fin = s.finalizer;
  if (h !== undefined && fin !== undefined) {
    const inner: TStmt = { k: "try", body: s.body, handler: h, finalizer: undefined };
    tryStmt(st, { k: "try", body: [inner], handler: undefined, finalizer: fin });
    return;
  }
  const t = temp(st);
  line(st, "{");
  st.indent += 1;
  line(st, "TsHandler " + t + ";");
  line(st, t + ".prev = zelk_handler;");
  line(st, "zelk_handler = &" + t + ";");
  line(st, "if (setjmp(" + t + ".buf) == 0) {");
  exitBlock(st, { k: "try", handler: t, finalizer: fin }, s.body);
  st.indent += 1;
  line(st, "zelk_handler = " + t + ".prev;");
  st.indent -= 1;
  line(st, "} else {");
  st.indent += 1;
  if (h !== undefined) {
    if (h.sym !== undefined) line(st, declare(st, h.sym, t + ".value"));
    for (const x of h.body) stmt(st, x);
  } else {
    line(st, "{");
    block(st, fin ?? []);
    line(st, "}");
    line(st, "zelk_throw_value(" + t + ".value);");
  }
  st.indent -= 1;
  line(st, "}");
  for (const x of fin ?? []) stmt(st, x);
  st.indent -= 1;
  line(st, "}");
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
      exitBlock(st, { k: "loop" }, s.body);
      line(st, "}");
      return;
    case "dowhile":
      line(st, "do {");
      exitBlock(st, { k: "loop" }, s.body);
      line(st, "} while (" + expr(st, s.cond) + ");");
      return;
    case "for": {
      line(st, "{");
      st.indent += 1;
      for (const i of s.init) stmt(st, i);
      const cond = s.cond === undefined ? "" : expr(st, s.cond);
      const update = s.update === undefined ? "" : "(void)" + expr(st, s.update);
      line(st, "for (; " + cond + "; " + update + ") {");
      exitBlock(st, { k: "loop" }, s.body);
      line(st, "}");
      st.indent -= 1;
      line(st, "}");
      return;
    }
    case "forof": {
      const arr = temp(st);
      const index = temp(st);
      const elem = elemRepOfType(s.sym.declared);
      line(st, "{");
      st.indent += 1;
      line(st, "TsArray* " + arr + " = " + expr(st, s.iter) + ";");
      line(st, "for (uint32_t " + index + " = 0; " + index + " < " + arr + "->len; " + index + "++) {");
      st.indent += 1;
      line(
        st,
        declare(
          st,
          s.sym,
          convert(elemRead(arr, elem, index), elemValueRep(elem), repOfType(s.sym.declared)),
        ),
      );
      st.exits.push({ k: "loop" });
      for (const b of s.body) stmt(st, b);
      st.exits.pop();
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
      line(st, "TsMapIter " + it + " = zelk_map_iter(" + expr(st, s.iter) + ");");
      line(st, "for (TsMapEntry* " + entry + "; (" + entry + " = zelk_map_next(&" + it + ")) != NULL;) {");
      st.indent += 1;
      const key = s.key;
      if (key !== undefined) {
        const rep = repOfType(key.declared);
        line(st, declare(st, key, entry + "->key." + (rep === "str" ? "str" : "num")));
      }
      const value = s.value;
      if (value !== undefined) {
        const rep = repOfType(value.declared);
        line(st, declare(st, value, entryValue(entry, rep)));
      }
      st.exits.push({ k: "loop" });
      for (const b of s.body) stmt(st, b);
      st.exits.pop();
      st.indent -= 1;
      line(st, "}");
      st.indent -= 1;
      line(st, "}");
      return;
    }
    case "return": {
      const r = st.inlineRet;
      const e = s.e;
      if (r === undefined && leavesTry(st, 0)) {
        line(st, "{");
        st.indent += 1;
        const v = e === undefined ? "" : temp(st);
        if (e !== undefined) line(st, cType(repOf(e)) + " " + v + " = " + expr(st, e) + ";");
        leaveTries(st, 0);
        line(st, e === undefined ? "return;" : "return " + v + ";");
        st.indent -= 1;
        line(st, "}");
      } else if (r === undefined) {
        line(st, e === undefined ? "return;" : "return " + expr(st, e) + ";");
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
    case "throwval":
      line(st, "zelk_throw_value(" + expr(st, s.e) + ");");
      return;
    case "break":
    case "continue":
      leaveTries(st, jumpTarget(st, s.k === "break") + 1);
      line(st, s.k + ";");
      return;
    case "block":
      line(st, "{");
      block(st, s.body);
      line(st, "}");
      return;
    case "switch":
      switchStmt(st, s);
      return;
    case "try":
      tryStmt(st, s);
      return;
  }
}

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
  if (s.exhaustive) line(st, "default: zelk_unreachable();");
  for (let i = 0; i < s.bodies.length; i++) {
    line(st, "case " + i + ": {");
    exitBlock(st, { k: "switch" }, s.bodies[i] ?? []);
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
      const n = layoutNumber(st, code.layout);
      const struct = "TsObj_" + n;
      line(st, "TsCommandOutput r = zelk_sys_run_command(" + params.join(", ") + ");");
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

function zeroValue(rep: Rep): string {
  if (rep === "f64") return "0";
  if (rep === "bool") return "false";
  if (rep === "val") return "ZELK_UNDEFINED";
  return "NULL";
}

function paramName(st: EmitState, p: VarSym): string {
  return p.cell || isIntVar(st, p) || st.volatiles.has(p.cname) ? "arg_" + p.cname : p.cname;
}

function paramCells(st: EmitState, fn: FuncSym): void {
  for (const p of fn.params) {
    if (isIntVar(st, p)) {
      line(st, "int32_t" + volatile(st, p) + " " + p.cname + " = (int32_t)" + paramName(st, p) + ";");
    } else if (paramName(st, p) !== p.cname) line(st, declare(st, p, paramName(st, p)));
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
  if (fn.env !== undefined) params.push("TsFunc* self");
  for (const p of fn.params) params.push(cType(repOfType(p.declared)) + " " + paramName(st, p));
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

// The locals that a protected region of a try statement assigns but does not declare: C11 7.13.2.1 leaves
// such a local indeterminate after longjmp unless it is volatile.
function volatileLocals(prog: TProgram): Map<string, boolean> {
  const out: Map<string, boolean> = new Map();
  const bodies: TStmt[][] = [prog.main];
  for (const f of prog.funcs) bodies.push(f.body);
  for (const e of exprsOf(prog)) {
    if (e.k === "closure") bodies.push(e.body);
  }
  for (const b of bodies) addVolatiles(out, b);
  return out;
}

function addVolatiles(out: Map<string, boolean>, body: TStmt[]): void {
  for (const s of body) {
    if (s.k === "try") {
      const h = s.handler;
      const regions = [s.body];
      if (h !== undefined && s.finalizer !== undefined) regions.push(h.body);
      for (const r of regions) {
        const exprs = exprsOfStmts(r);
        const declared: Map<string, boolean> = new Map();
        addDeclared(declared, r);
        for (const e of exprs) {
          if (e.k === "inline") {
            for (const p of e.params) declared.set(p.cname, true);
            addDeclared(declared, e.body);
          }
          if (e.k === "closure") {
            for (const p of e.fn.params) declared.set(p.cname, true);
            addDeclared(declared, e.body);
          }
        }
        for (const e of exprs) {
          if (e.k !== "assign" && e.k !== "compound" && e.k !== "update" && e.k !== "append") continue;
          const t = e.target;
          if (t.k === "var" && !t.sym.cell && !t.sym.global && !declared.has(t.sym.cname)) {
            out.set(t.sym.cname, true);
          }
        }
      }
    }
    for (const c of childStmts(s)) addVolatiles(out, c);
  }
}

function addDeclared(out: Map<string, boolean>, body: TStmt[]): void {
  for (const s of body) {
    if (s.k === "decl" || s.k === "forof" || s.k === "switch") out.set(s.sym.cname, true);
    if (s.k === "mapforof") {
      if (s.key !== undefined) out.set(s.key.cname, true);
      if (s.value !== undefined) out.set(s.value.cname, true);
    }
    if (s.k === "try" && s.handler !== undefined && s.handler.sym !== undefined) {
      out.set(s.handler.sym.cname, true);
    }
    for (const c of childStmts(s)) addDeclared(out, c);
  }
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
    inlineRet: undefined,
    slots: [],
    exits: [],
    volatiles: volatileLocals(prog),
    ranges: prog.ranges,
    fixedParams: new Map(),
  };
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
  endFrame(st, mainOuter, "void zelk_main(void)");
  line(st, "}");
  for (let n = 0; n < st.arrows.length; n++) {
    const a = st.arrows[n];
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
  let header = '// Generated by zelk\n#include "zelk.h"\n\n';
  for (const d of st.stringDecls) header += d + "\n";
  if (st.stringDecls.length > 0) header += "\n";
  if (st.propNames.size > 0) {
    const names: string[] = [];
    for (const [name, n] of st.propNames) names.push(n + " " + name);
    header += "// Property names in shapes: " + names.join(", ") + "\n";
  }
  for (const f of prog.funcs) header += signature(st, f.sym) + ";\n";
  for (const a of st.arrows) header += signature(st, a.fn) + ";\n";
  if (prog.funcs.length + st.arrows.length > 0) header += "\n";
  for (const d of st.layoutDecls) header += d + "\n";
  if (st.layoutDecls.length > 0) header += "\n";
  return header + st.out.join("\n") + "\n";
}
