// C emitter. Translates the typed IR into GNU C (statement expressions are used for temporaries).
//
// JavaScript evaluates operands left to right, while C leaves the order unspecified. When an operand
// other than the first has a side effect, all operands are first evaluated into temporaries in
// source order.

import { numberToString } from "./sys.ts";
import { FuncSym, hasSideEffect, Rep, repOf, repOfType, TExpr, TProgram, TStmt } from "./tir.ts";

interface EmitState {
  out: string[];
  indent: number;
  nextTemp: number;
}

function cType(rep: Rep): string {
  if (rep === "f64") return "double";
  if (rep === "bool") return "bool";
  return "void";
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

// Evaluates operands in order. Returns C declarations of temporaries and the operand expressions
// to use afterwards.
function sequence(st: EmitState, operands: TExpr[]): { decls: string; vals: string[] } {
  let needTemps = false;
  let i = 1;
  while (i < operands.length) {
    const o = operands[i];
    if (o !== undefined && hasSideEffect(o)) needTemps = true;
    i += 1;
  }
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
    case "var":
      return e.sym.cname;
    case "assign":
      return "(" + e.sym.cname + " = " + expr(st, e.value) + ")";
    case "compound": {
      // x op= v reads x before evaluating v
      if (!hasSideEffect(e.value)) {
        return "(" + e.sym.cname + " = " + arith(e.op, e.sym.cname, expr(st, e.value)) + ")";
      }
      const t = temp(st);
      return "({ double " + t + " = " + e.sym.cname + "; " + e.sym.cname + " = " +
        arith(e.op, t, expr(st, e.value)) + "; })";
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
      const op = e.op === "===" ? "==" : e.op === "!==" ? "!=" : e.op;
      return withDecls(s.decls, "(" + (s.vals[0] ?? "") + " " + op + " " + (s.vals[1] ?? "") + ")");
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
        const fn = repOf(a) === "bool" ? "tsac_log_bool" : "tsac_log_num";
        code += fn + "(" + (vals[i] ?? "") + "); ";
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
      line(st, cType(repOfType(s.sym.declared)) + " " + s.sym.cname + " = " + expr(st, s.init) + ";");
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
  const st: EmitState = { out: [], indent: 0, nextTemp: 0 };
  line(st, "// Generated by tsac");
  line(st, '#include "tsac.h"');
  line(st, "");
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
  return st.out.join("\n") + "\n";
}
