// Calls of functions, of console.log and Math functions, and of methods of strings and arrays.

import { Expr } from "../ast.ts";
import { repOfType, TExpr } from "../tir.ts";
import {
  arrayElem,
  assignable,
  hasMember,
  isNumberType,
  NUMBER,
  Type,
  typeToString,
  widen,
} from "../types.ts";
import {
  Checked,
  coerceTo,
  Cx,
  Env,
  errorResult,
  NEVER,
  receiverError,
  report,
  requireNumber,
} from "./context.ts";
import { invalidateAll, invalidateProperty } from "./env.ts";
import { checkExpr, checkValue } from "./expr.ts";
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
  if (callee.kind === "Member") return checkMethodCall(cx, e, callee, env);
  if (callee.kind !== "Ident") {
    report(
      cx,
      callee.pos,
      "only calls to top-level functions, supported methods, console.log, Math.floor and Math.sqrt are supported",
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
    if (m.k === "arr" || m.k === "obj" || m.k === "unknown") return false;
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
  if (obj.rep === "str" && callee.name === "charCodeAt") {
    if (e.args.length !== 1) {
      report(cx, e.pos, "Expected 1 arguments, but got " + e.args.length + ".");
      return errorResult();
    }
    const a = e.args[0];
    if (a === undefined) return errorResult();
    const r = checkExpr(cx, a, env, false);
    if (!isNumberType(r.ty)) {
      report(
        cx,
        a.pos,
        "Argument of type '" + typeToString(r.ty) + "' is not assignable to parameter of type 'number'.",
      );
    }
    return { e: { k: "charcode", s: obj.e, index: r.e }, ty: NUMBER, rep: "f64" };
  }
  const elem = arrayElem(obj.ty);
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
