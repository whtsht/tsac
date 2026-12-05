// C emitter. Translates the typed IR into GNU C (statement expressions are used for temporaries).
//
// JavaScript evaluates operands left to right, while C leaves the order unspecified. When an operand
// has a side effect and another operand is not a constant, all operands are first evaluated into
// temporaries in source order.
//
// String literals become static TsString objects; equal literals share one object.
// Array elements are stored unboxed: a number[] holds doubles, a string[] holds TsString pointers.
// Values of union types are TsValue structs (a tag and a payload).

import { numberToString } from "./sys.ts";
import { FuncSym, hasSideEffect, Rep, repOf, repOfType, TExpr, TProgram, TStmt } from "./tir.ts";

interface EmitState {
  out: string[];
  indent: number;
  nextTemp: number;
  // String literal value -> C name of its static object
  strings: Map<string, string>;
  stringDecls: string[];
}

function cType(rep: Rep): string {
  if (rep === "f64") return "double";
  if (rep === "bool") return "bool";
  if (rep === "str") return "TsString*";
  if (rep === "arr") return "TsArray*";
  if (rep === "val") return "TsValue";
  return "void";
}

// Suffix of the runtime functions specialized for a representation (tsac_box_num etc.)
function repName(rep: Rep): string {
  if (rep === "f64") return "num";
  if (rep === "bool") return "bool";
  if (rep === "str") return "str";
  if (rep === "arr") return "arr";
  return "val";
}

// Result of typeof for a value of a representation other than "val"
function typeofRep(rep: Rep): string {
  if (rep === "f64") return "number";
  if (rep === "bool") return "boolean";
  if (rep === "str") return "string";
  return "object";
}

// TsValue tag tested by `typeof v === name`, or undefined when no tsac value has that typeof
function typeofTag(name: string): string | undefined {
  if (name === "undefined") return "TSAC_TAG_UNDEFINED";
  if (name === "number") return "TSAC_TAG_NUMBER";
  if (name === "boolean") return "TSAC_TAG_BOOLEAN";
  if (name === "string") return "TSAC_TAG_STRING";
  if (name === "object") return "TSAC_TAG_ARRAY";
  return undefined;
}

// Evaluates e for its side effects and yields the C expression `value`
function after(st: EmitState, e: TExpr, value: string): string {
  if (!hasSideEffect(e)) return value;
  return "((void)" + expr(st, e) + ", " + value + ")";
}

// Member of TsValue's payload union holding a value of the representation
function payload(rep: Rep): string {
  if (rep === "f64") return "num";
  if (rep === "bool") return "boolean";
  if (rep === "str") return "str";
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

function temp(st: EmitState): string {
  const t = "t" + st.nextTemp;
  st.nextTemp += 1;
  return t;
}

function isConstant(e: TExpr): boolean {
  return e.k === "num" || e.k === "bool" || e.k === "str" || e.k === "undef";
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

function withDecls(decls: string, e: string): string {
  if (decls.length === 0) return e;
  return "({ " + decls + e + "; })";
}

function elemRef(arr: string, elem: Rep, index: string): string {
  return "TSAC_ARR_DATA(" + arr + ", " + cType(elem) + ")[" + index + "]";
}

function pushFn(elem: Rep): string {
  if (elem === "f64") return "tsac_arr_push_f64";
  if (elem === "bool") return "tsac_arr_push_bool";
  if (elem === "val") return "tsac_arr_push_val";
  return "tsac_arr_push_ptr";
}

function arith(op: string, l: string, r: string): string {
  if (op === "%") return "fmod(" + l + ", " + r + ")";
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
    case "var":
      return e.sym.cname;
    case "assign": {
      // The value is evaluated before the store; a store inside the value must not be unsequenced
      // with the outer store (`x = (x = 5) + 1`)
      if (!hasSideEffect(e.value)) return "(" + e.sym.cname + " = " + expr(st, e.value) + ")";
      const t = temp(st);
      return "({ " + cType(repOf(e.value)) + " " + t + " = " + expr(st, e.value) + "; " + e.sym.cname +
        " = " +
        t + "; })";
    }
    case "compound": {
      // x op= v reads x before evaluating v
      if (!hasSideEffect(e.value)) {
        return "(" + e.sym.cname + " = " + arith(e.op, e.sym.cname, expr(st, e.value)) + ")";
      }
      const t = temp(st);
      const u = temp(st);
      return "({ double " + t + " = " + e.sym.cname + "; double " + u + " = " + expr(st, e.value) + "; " +
        e.sym.cname + " = " + arith(e.op, t, u) + "; })";
    }
    case "append": {
      // x += v reads x before evaluating v
      if (!hasSideEffect(e.value)) {
        return "(" + e.sym.cname + " = tsac_str_concat(" + e.sym.cname + ", " + expr(st, e.value) + "))";
      }
      const t = temp(st);
      const u = temp(st);
      return "({ TsString* " + t + " = " + e.sym.cname + "; TsString* " + u + " = " + expr(st, e.value) +
        "; " +
        e.sym.cname + " = tsac_str_concat(" + t + ", " + u + "); })";
    }
    case "update":
      return e.prefix ? "(" + e.op + e.sym.cname + ")" : "(" + e.sym.cname + e.op + ")";
    case "neg":
      return "(-" + expr(st, e.e) + ")";
    case "not":
      return "(!" + expr(st, e.e) + ")";
    case "arith": {
      const s = sequence(st, [e.l, e.r]);
      return withDecls(s.decls, arith(e.op, s.vals[0] ?? "", s.vals[1] ?? ""));
    }
    case "cmp": {
      const s = sequence(st, [e.l, e.r]);
      const l = s.vals[0] ?? "";
      const r = s.vals[1] ?? "";
      if (e.rep === "str") {
        if (e.op === "===") return withDecls(s.decls, "tsac_str_eq(" + l + ", " + r + ")");
        if (e.op === "!==") return withDecls(s.decls, "(!tsac_str_eq(" + l + ", " + r + "))");
        return withDecls(s.decls, "(tsac_str_compare(" + l + ", " + r + ") " + e.op + " 0)");
      }
      if (e.rep === "val") {
        if (e.op === "===") return withDecls(s.decls, "tsac_val_eq(" + l + ", " + r + ")");
        return withDecls(s.decls, "(!tsac_val_eq(" + l + ", " + r + "))");
      }
      const op = e.op === "===" ? "==" : e.op === "!==" ? "!=" : e.op;
      return withDecls(s.decls, "(" + l + " " + op + " " + r + ")");
    }
    case "isundef": {
      if (repOf(e.e) === "val") return "(" + expr(st, e.e) + ".tag == TSAC_TAG_UNDEFINED)";
      // A value of another representation is never undefined
      if (!hasSideEffect(e.e)) return "false";
      return "((void)" + expr(st, e.e) + ", false)";
    }
    case "box":
      return "tsac_box_" + repName(repOf(e.e)) + "(" + expr(st, e.e) + ")";
    case "unbox":
      return expr(st, e.e) + ".u." + payload(e.rep);
    case "coalesce": {
      const t = temp(st);
      const other = e.rep === "val" ? t : t + ".u." + payload(e.rep);
      return "({ TsValue " + t + " = " + expr(st, e.l) + "; " + t + ".tag == TSAC_TAG_UNDEFINED ? " +
        expr(st, e.r) + " : " + other + "; })";
    }
    case "tostr":
      return "tsac_str_from_" + repName(repOf(e.e)) + "(" + expr(st, e.e) + ")";
    case "typeof": {
      const rep = repOf(e.e);
      if (rep === "val") return "tsac_typeof(" + expr(st, e.e) + ")";
      return after(st, e.e, stringLiteral(st, typeofRep(rep)));
    }
    case "typeis": {
      const rep = repOf(e.e);
      if (rep !== "val") return after(st, e.e, typeofRep(rep) === e.name ? "true" : "false");
      const tag = typeofTag(e.name);
      if (tag === undefined) return after(st, e.e, "false");
      return "(" + expr(st, e.e) + ".tag == " + tag + ")";
    }
    case "cast": {
      let mask = 0;
      for (const t of e.tags) mask += Math.pow(2, t);
      const arrType = e.arrType === undefined ? "NULL" : '"' + e.arrType + '"';
      const target = '"' + e.target + '"';
      if (repOf(e.e) === "arr") {
        return "tsac_check_arr(" + expr(st, e.e) + ", " + arrType + ", " + target + ")";
      }
      return "tsac_check_val(" + expr(st, e.e) + ", " + mask + "u, " + arrType + ", " + target + ")";
    }
    case "concat": {
      const s = sequence(st, [e.l, e.r]);
      return withDecls(s.decls, "tsac_str_concat(" + (s.vals[0] ?? "") + ", " + (s.vals[1] ?? "") + ")");
    }
    case "strlen":
      return "((double)" + expr(st, e.e) + "->len)";
    case "charcode": {
      const s = sequence(st, [e.s, e.index]);
      return withDecls(
        s.decls,
        "tsac_str_char_code_at(" + (s.vals[0] ?? "") + ", " + (s.vals[1] ?? "") + ")",
      );
    }
    case "arrlit": {
      // Elements are stored by separate statements, so they are evaluated in order
      const t = temp(st);
      const hasPointers = e.elem === "str" || e.elem === "arr" || e.elem === "val";
      let code = "({ TsArray* " + t + " = tsac_arr_new(" + e.elems.length + ", sizeof(" + cType(e.elem) +
        "), " + (hasPointers ? "true" : "false") + ', "' + e.elemType + '"); ';
      let i = 0;
      for (const x of e.elems) {
        code += elemRef(t, e.elem, "" + i) + " = " + expr(st, x) + "; ";
        i += 1;
      }
      return code + t + "; })";
    }
    case "arrlen":
      return "((double)" + expr(st, e.e) + "->len)";
    case "index": {
      // The array is stored in a temporary so that it is evaluated once and before the index
      const arr = temp(st);
      const decl = "TsArray* " + arr + " = " + expr(st, e.arr) + "; ";
      if (e.checked) {
        const at = "tsac_arr_checked_index(" + arr + ", " + expr(st, e.index) + ")";
        return "({ " + decl + elemRef(arr, e.elem, at) + "; })";
      }
      const k = temp(st);
      const elem = elemRef(arr, e.elem, k);
      const value = e.elem === "val" ? elem : "tsac_box_" + repName(e.elem) + "(" + elem + ")";
      return "({ " + decl + "int64_t " + k + " = tsac_arr_index(" + arr + ", " + expr(st, e.index) + "); " +
        k +
        " < 0 ? TSAC_UNDEFINED : " + value + "; })";
    }
    case "push": {
      const s = sequence(st, [e.arr, e.value]);
      return withDecls(s.decls, pushFn(e.elem) + "(" + (s.vals[0] ?? "") + ", " + (s.vals[1] ?? "") + ")");
    }
    case "and":
      return "(" + expr(st, e.l) + " && " + expr(st, e.r) + ")";
    case "or":
      return "(" + expr(st, e.l) + " || " + expr(st, e.r) + ")";
    case "call": {
      const s = sequence(st, e.args);
      return withDecls(s.decls, e.fn.cname + "(" + s.vals.join(", ") + ")");
    }
    case "math":
      return e.fn + "(" + expr(st, e.arg) + ")";
    case "log": {
      // All arguments are evaluated before anything is printed
      let code = "({ ";
      const vals: string[] = [];
      for (const a of e.args) {
        const t = temp(st);
        code += cType(repOf(a)) + " " + t + " = " + expr(st, a) + "; ";
        vals.push(t);
      }
      code += "tsac_log_begin(); ";
      let i = 0;
      for (const a of e.args) {
        if (i > 0) code += "tsac_log_sep(); ";
        code += "tsac_log_" + repName(repOf(a)) + "(" + (vals[i] ?? "") + "); ";
        i += 1;
      }
      return code + "tsac_log_end(); })";
    }
  }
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
      if (s.sym.global) line(st, s.sym.cname + " = " + expr(st, s.init) + ";");
      else line(st, cType(repOfType(s.sym.declared)) + " " + s.sym.cname + " = " + expr(st, s.init) + ";");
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
      const elem = repOfType(s.sym.declared);
      line(st, "{");
      st.indent += 1;
      line(st, "TsArray* " + arr + " = " + expr(st, s.iter) + ";");
      line(st, "for (uint32_t " + index + " = 0; " + index + " < " + arr + "->len; " + index + "++) {");
      st.indent += 1;
      line(st, cType(elem) + " " + s.sym.cname + " = " + elemRef(arr, elem, index) + ";");
      for (const b of s.body) stmt(st, b);
      st.indent -= 1;
      line(st, "}");
      st.indent -= 1;
      line(st, "}");
      return;
    }
    case "return":
      line(st, s.e === undefined ? "return;" : "return " + expr(st, s.e) + ";");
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
  }
}

function signature(fn: FuncSym): string {
  const params: string[] = [];
  for (const p of fn.params) params.push(cType(repOfType(p.declared)) + " " + p.cname);
  return "static " + cType(repOfType(fn.ret)) + " " + fn.cname + "(" +
    (params.length === 0 ? "void" : params.join(", ")) + ")";
}

export function emitC(prog: TProgram): string {
  const st: EmitState = { out: [], indent: 0, nextTemp: 0, strings: new Map(), stringDecls: [] };
  // The garbage collector scans global variables, so the values they hold stay alive
  for (const g of prog.globals) line(st, "static " + cType(repOfType(g.declared)) + " " + g.cname + ";");
  for (const f of prog.funcs) line(st, signature(f.sym) + ";");
  for (const f of prog.funcs) {
    line(st, "");
    line(st, signature(f.sym) + " {");
    block(st, f.body);
    line(st, "}");
  }
  line(st, "");
  line(st, "void tsac_main(void) {");
  block(st, prog.main);
  line(st, "}");
  // String literals are collected while the code is emitted, so the header is assembled last
  let header = '// Generated by tsac\n#include "tsac.h"\n\n';
  for (const d of st.stringDecls) header += d + "\n";
  if (st.stringDecls.length > 0) header += "\n";
  return header + st.out.join("\n") + "\n";
}
