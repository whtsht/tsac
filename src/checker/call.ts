// Calls of functions, of console.log, Math and String functions, and of methods of strings and arrays.

import { Expr } from "../ast.ts";
import { repOfType, StrFn, strFnRep, TExpr } from "../tir.ts";
import {
  arrayElem,
  assignable,
  BOOLEAN,
  hasMember,
  NUMBER,
  STRING,
  Type,
  typeToString,
  UNDEFINED,
  union,
  widen,
} from "../types.ts";
import {
  Checked,
  coerceTo,
  Cx,
  Env,
  errorResult,
  failed,
  NEVER,
  receiverError,
  report,
  requireNumber,
} from "./context.ts";
import { invalidateAll, invalidateProperty } from "./env.ts";
import { checkExpr, checkValue } from "./expr.ts";
import { checkMapMethod } from "./map.ts";
import { lookup } from "./names.ts";
import { invarianceNote } from "./resolve.ts";

function isBuiltinObject(cx: Cx, e: Expr, name: string): boolean {
  return e.kind === "Ident" && e.name === name && lookup(cx, name) === undefined;
}

export function checkCall(cx: Cx, e: Expr & { kind: "Call" }, env: Env): Checked {
  const callee = e.callee;
  if (callee.kind === "Member" && isBuiltinObject(cx, callee.object, "console") && callee.name === "log") {
    const args: TExpr[] = [];
    let i = 0;
    for (const a of e.args) {
      const r = checkExpr(cx, a, env, false);
      if (!isPrimitiveType(r.ty)) {
        report(
          cx,
          a.pos,
          "console.log arguments must be of a primitive type (got '" + typeToString(r.ty) + "')",
        );
      }
      if (i === 0 && e.args.length > 1 && hasMember(r.ty, "str") && !isFormatFree(r.ty)) {
        report(
          cx,
          a.pos,
          "when console.log has several arguments, a string first argument must be a literal without '%' " +
            "(console.log would interpret '%' as a format specifier)",
        );
      }
      args.push(r.e);
      i += 1;
    }
    return { e: { k: "log", args: args }, ty: NEVER, rep: "void" };
  }
  if (
    callee.kind === "Member" && isBuiltinObject(cx, callee.object, "Math") &&
    (callee.name === "floor" || callee.name === "sqrt")
  ) {
    if (e.args.length !== 1) {
      report(cx, e.pos, "Expected 1 arguments, but got " + e.args.length + ".");
      return errorResult();
    }
    const a = e.args[0];
    if (a === undefined) return errorResult();
    const r = checkExpr(cx, a, env, false);
    requireNumber(cx, r, a.pos);
    return { e: { k: "math", fn: callee.name, arg: r.e }, ty: NUMBER, rep: "f64" };
  }
  if (
    callee.kind === "Member" && isBuiltinObject(cx, callee.object, "String") && callee.name === "fromCharCode"
  ) {
    if (e.args.length !== 1) {
      report(
        cx,
        e.pos,
        "String.fromCharCode is only supported with exactly one argument (got " + e.args.length + ")",
      );
      return errorResult();
    }
    const args = checkArgs(cx, e, env, undefined, [NUMBER], 1, []);
    if (args === undefined) return errorResult();
    return strFnResult("fromCharCode", args);
  }
  if (callee.kind === "Member") return checkMethodCall(cx, e, callee, env);
  if (callee.kind !== "Ident") {
    report(
      cx,
      callee.pos,
      "only calls to top-level functions, supported methods, console.log, Math.floor, Math.sqrt and " +
        "String.fromCharCode are supported",
    );
    return errorResult();
  }
  const b = lookup(cx, callee.name);
  if (b === undefined) {
    report(cx, callee.pos, "Cannot find name '" + callee.name + "'.");
    return errorResult();
  }
  if (b.k !== "func") {
    report(cx, callee.pos, "This expression is not callable.");
    return errorResult();
  }
  const fn = b.fn;
  if (cx.func === undefined) cx.topCalls.push({ callee: fn.name, pos: e.pos, done: cx.topDone });
  else {
    const calls = cx.calls.get(cx.func);
    if (calls === undefined) cx.calls.set(cx.func, [fn.name]);
    else calls.push(fn.name);
  }
  if (e.args.length !== fn.params.length) {
    report(cx, e.pos, "Expected " + fn.params.length + " arguments, but got " + e.args.length + ".");
    return errorResult();
  }
  const args: TExpr[] = [];
  let i = 0;
  for (const a of e.args) {
    const p = fn.params[i];
    const r = checkValue(cx, a, env, p === undefined ? undefined : p.declared);
    if (p !== undefined && !assignable(r.ty, p.declared)) {
      report(
        cx,
        a.pos,
        "Argument of type '" + typeToString(r.ty) + "' is not assignable to parameter of type '" +
          typeToString(p.declared) + "'." + invarianceNote(r.ty, p.declared),
      );
    }
    args.push(p === undefined ? r.e : coerceTo(r, p.declared));
    i += 1;
  }
  invalidateAll(cx, env);
  return {
    e: { k: "call", fn: fn, args: args },
    ty: fn.ret === undefined ? NEVER : fn.ret,
    rep: repOfType(fn.ret),
  };
}

function isPrimitiveType(t: Type): boolean {
  for (const m of t) {
    if (m.k === "arr" || m.k === "map" || m.k === "obj" || m.k === "unknown") return false;
  }
  return true;
}

// Whether a function with this return type may end without a value (tsc 5.1 and later)
export function acceptsUndefined(t: Type): boolean {
  return hasMember(t, "undef") || hasMember(t, "unknown");
}

// Values of type unknown are only stored, passed, returned, inspected with typeof and converted
// with `as`. tsc allows more (comparisons, string conversion, console.log); tsac rejects those.
export function rejectUnknown(cx: Cx, t: Type, pos: number, what: string): void {
  if (hasMember(t, "unknown")) {
    report(cx, pos, what + " a value of type 'unknown' is not supported (use typeof or 'as' first)");
  }
}

// Whether console.log leaves a first argument of this type unchanged when other arguments follow:
// every value is a string literal without '%'.
function isFormatFree(t: Type): boolean {
  for (const m of t) {
    if (m.k !== "str" || m.lit === undefined || m.lit.includes("%")) return false;
  }
  return true;
}

// A method of String.prototype: the types of its parameters, of which the first `required` must be
// given, and the values that the others take when they are omitted
interface StringMethod {
  fn: StrFn;
  params: Type[];
  required: number;
  defaults: TExpr[];
}

function stringMethod(name: string): StringMethod | undefined {
  const zero: TExpr = { k: "num", v: 0 };
  switch (name) {
    case "charCodeAt":
      return { fn: "charCodeAt", params: [NUMBER], required: 1, defaults: [] };
    case "charAt":
      return { fn: "charAt", params: [NUMBER], required: 1, defaults: [] };
    case "slice":
      // An omitted end is the length of the string; a position of +Infinity is clamped to it
      return {
        fn: "slice",
        params: [NUMBER, NUMBER],
        required: 0,
        defaults: [zero, { k: "num", v: Infinity }],
      };
    case "startsWith":
      return { fn: "startsWith", params: [STRING, NUMBER], required: 1, defaults: [zero] };
    case "includes":
      return { fn: "includes", params: [STRING, NUMBER], required: 1, defaults: [zero] };
    case "indexOf":
      return { fn: "indexOf", params: [STRING, NUMBER], required: 1, defaults: [zero] };
    case "repeat":
      return { fn: "repeat", params: [NUMBER], required: 1, defaults: [] };
  }
  return undefined;
}

// Checks the arguments of a call of a built-in function with parameters of type number or string.
// Returns the receiver, if any, followed by the arguments and the default values of the omitted ones
// (defaults[i] belongs to params[required + i]), or undefined when the number of arguments is wrong.
function checkArgs(
  cx: Cx,
  e: Expr & { kind: "Call" },
  env: Env,
  receiver: TExpr | undefined,
  params: Type[],
  required: number,
  defaults: TExpr[],
): TExpr[] | undefined {
  if (e.args.length < required || e.args.length > params.length) {
    const expected = required === params.length ? "" + required : required + "-" + params.length;
    report(cx, e.pos, "Expected " + expected + " arguments, but got " + e.args.length + ".");
    return undefined;
  }
  const out: TExpr[] = receiver === undefined ? [] : [receiver];
  let i = 0;
  for (const a of e.args) {
    const p = params[i] ?? NUMBER;
    const r = checkExpr(cx, a, env, false);
    const ok = failed(r) || (assignable(r.ty, p) && r.rep === repOfType(p));
    if (!ok && i >= required && assignable(r.ty, union(p, UNDEFINED))) {
      // tsc accepts undefined for an optional parameter; the runtime functions take a number or string
      report(cx, a.pos, "passing a value that can be undefined to an optional parameter is not supported");
    } else if (!ok) {
      report(
        cx,
        a.pos,
        "Argument of type '" + typeToString(r.ty) + "' is not assignable to parameter of type '" +
          typeToString(p) + "'.",
      );
    }
    out.push(r.e);
    i += 1;
  }
  while (i < params.length) {
    const d = defaults[i - required];
    if (d !== undefined) out.push(d);
    i += 1;
  }
  return out;
}

function strFnResult(fn: StrFn, args: TExpr[]): Checked {
  const rep = strFnRep(fn);
  const ty = rep === "f64" ? NUMBER : rep === "bool" ? BOOLEAN : STRING;
  return { e: { k: "strfn", fn: fn, args: args }, ty: ty, rep: rep };
}

function checkMethodCall(
  cx: Cx,
  e: Expr & { kind: "Call" },
  callee: Expr & { kind: "Member" },
  env: Env,
): Checked {
  const obj = checkExpr(cx, callee.object, env, false);
  const recvErr = receiverError(obj);
  if (recvErr !== undefined) {
    report(cx, callee.pos, recvErr);
    return errorResult();
  }
  if (obj.rep === "map") return checkMapMethod(cx, e, callee, obj, env);
  if (obj.rep === "str") {
    const m = stringMethod(callee.name);
    if (m !== undefined) {
      const args = checkArgs(cx, e, env, obj.e, m.params, m.required, m.defaults);
      if (args === undefined) return errorResult();
      return strFnResult(m.fn, args);
    }
  }
  const elem = arrayElem(obj.ty);
  if (elem !== undefined && callee.name === "join") {
    if (repOfType(elem) !== "str") {
      report(cx, callee.pos, "join is only supported on arrays of strings");
      return errorResult();
    }
    const args = checkArgs(cx, e, env, obj.e, [STRING], 0, [{ k: "str", v: "," }]);
    if (args === undefined) return errorResult();
    return strFnResult("join", args);
  }
  if (elem !== undefined && callee.name === "push") {
    if (e.args.length !== 1) {
      report(cx, e.pos, "push is only supported with exactly one argument (got " + e.args.length + ")");
      return errorResult();
    }
    const a = e.args[0];
    if (a === undefined) return errorResult();
    const r = checkValue(cx, a, env, elem);
    if (!assignable(r.ty, elem)) {
      report(
        cx,
        a.pos,
        "Argument of type '" + typeToString(r.ty) + "' is not assignable to parameter of type '" +
          typeToString(elem) + "'." + invarianceNote(r.ty, elem),
      );
    }
    // tsc keeps the narrowing of `x.length`; only the sound one is discarded
    invalidateProperty(cx, env, "length");
    return {
      e: { k: "push", elem: repOfType(elem), arr: obj.e, value: coerceTo(r, elem) },
      ty: NUMBER,
      rep: "f64",
    };
  }
  report(
    cx,
    callee.pos,
    "method '" + callee.name + "' is not supported on type '" + typeToString(widen(obj.ty)) + "'",
  );
  return errorResult();
}
