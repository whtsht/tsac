// Calls of functions (including namespace members and intrinsic functions), of function values, of
// console.log, Math functions, String.fromCharCode and parseInt, and of methods of strings, arrays and
// classes. Also `new Array`.

import { Expr } from "../ast.ts";
import { FuncSym, MathFn, repOfType, StrFn, strFnRep, TExpr, VarSym } from "../tir.ts";
import {
  arrayElem,
  arrayOf,
  assignable,
  BOOLEAN,
  findProp,
  FnParam,
  hasMember,
  isNumberType,
  NUMBER,
  STRING,
  Type,
  typeEquals,
  typeToString,
  UNDEFINED,
  union,
  widen,
} from "../types.ts";
import {
  Binding,
  Checked,
  ClassSym,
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
import {
  invalidateAll,
  invalidateCall,
  invalidateElements,
  invalidateMissingElements,
  invalidateProperty,
} from "./env.ts";
import { checkExpr, checkObjectOf, checkValue } from "./expr.ts";
import { checkMapMethod } from "./map.ts";
import { holesAllowed, memberOf, withConstraints } from "./access.ts";
import {
  callableBeforeInit,
  checkStaticCall,
  classNamed,
  classOf,
  findMethod,
  isThis,
  reportMisplacedSuper,
} from "./class.ts";
import { lookup, namespaceMember } from "./names.ts";
import { checkFnCall, onlyFn } from "./closure.ts";
import { invarianceNote, resolveType } from "./resolve.ts";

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
  if (callee.kind === "Member" && isBuiltinObject(cx, callee.object, "Math")) {
    const mathFn = mathFunction(callee.name);
    if (mathFn !== undefined) {
      const variadic = mathFn === "max" || mathFn === "min";
      if (!variadic && e.args.length !== 1) {
        report(cx, e.pos, "Expected 1 arguments, but got " + e.args.length + ".");
        return errorResult();
      }
      const args: TExpr[] = [];
      for (const a of e.args) {
        const r = checkExpr(cx, a, env, false);
        requireNumber(cx, r, a.pos);
        args.push(r.e);
      }
      return { e: { k: "math", fn: mathFn, args: args }, ty: NUMBER, rep: "f64" };
    }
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
  if (callee.kind === "Ident" && callee.name === "parseInt" && lookup(cx, "parseInt") === undefined) {
    // An omitted radix is undefined, which ToInt32 converts to 0
    const args = checkArgs(cx, e, env, undefined, [STRING, NUMBER], 1, [{ k: "num", v: 0 }]);
    if (args === undefined) return errorResult();
    return strFnResult("parseInt", args);
  }
  let b: Binding | undefined = undefined;
  if (callee.kind === "Member") {
    const owner = classNamed(cx, callee.object);
    if (owner !== undefined) return checkStaticCall(cx, e, callee, owner, env);
    const ns = namespaceMember(cx, callee);
    if (!ns.isNamespace) return checkMethodCall(cx, e, callee, env);
    if (ns.binding === undefined) return errorResult();
    b = ns.binding;
  } else if (callee.kind !== "Ident") {
    const f = checkExpr(cx, callee, env, false);
    if (failed(f)) return errorResult();
    return checkFnCall(cx, f, e.args, e.pos, env);
  } else if (callee.name === "super") {
    reportMisplacedSuper(cx, callee.pos);
    return errorResult();
  } else {
    b = lookup(cx, callee.name);
    if (b === undefined) {
      report(cx, callee.pos, "Cannot find name '" + callee.name + "'.");
      return errorResult();
    }
  }
  if (b.k === "var") {
    const f = checkExpr(cx, callee, env, false);
    if (failed(f)) return errorResult();
    return checkFnCall(cx, f, e.args, e.pos, env);
  }
  if (b.k !== "func") {
    report(cx, callee.pos, "This expression is not callable.");
    return errorResult();
  }
  const fn = b.fn;
  if (fn.typeParams.length > 0) {
    report(cx, callee.pos, GENERIC_CALL);
    return errorResult();
  }
  recordCall(cx, fn, e.pos);
  const args = checkCallArgs(cx, e.args, e.pos, env, fn.params, fn.required);
  if (args === undefined) return errorResult();
  invalidateCall(cx, env, fn);
  return {
    e: { k: "call", fn: fn, args: args },
    ty: fn.ret === undefined ? NEVER : fn.ret,
    rep: repOfType(fn.ret),
  };
}

export const GENERIC_CALL = "calls of generic functions are not supported yet";

// Records a call of fn for the check of top-level calls (checkTopLevelCalls)
export function recordCall(cx: Cx, fn: FuncSym, pos: number): void {
  if (cx.func === undefined) cx.topCalls.push({ callee: fn, pos: pos, done: cx.topDone });
  else {
    const calls = cx.calls.get(cx.func);
    if (calls === undefined) cx.calls.set(cx.func, [fn.cname]);
    else calls.push(fn.cname);
  }
}

// Records a read of the top-level binding sym in the current function for the check of top-level calls
export function recordRead(cx: Cx, sym: VarSym): void {
  if (cx.func === undefined) return;
  const reads = cx.reads.get(cx.func);
  if (reads === undefined) cx.reads.set(cx.func, [sym]);
  else reads.push(sym);
}

// The message for a read of name before the module that declares it has been evaluated
export function notEvaluatedMessage(name: string): string {
  return "'" + name + "' is read before the module that declares it has been evaluated (JavaScript " +
    "throws a ReferenceError; in an import cycle, a module can be evaluated before a module it imports)";
}

// Checks the arguments of a call of a user-defined function with the given parameters, of which the
// first `required` are not optional. Returns the arguments followed by undefined for each omitted
// optional parameter, or undefined when the number of arguments is wrong.
export function checkCallArgs(
  cx: Cx,
  argExprs: Expr[],
  pos: number,
  env: Env,
  params: VarSym[],
  required: number,
): TExpr[] | undefined {
  if (argExprs.length < required || argExprs.length > params.length) {
    const n = params.length;
    const expected = required === n ? "" + n : required + "-" + n;
    report(cx, pos, "Expected " + expected + " arguments, but got " + argExprs.length + ".");
    return undefined;
  }
  const args: TExpr[] = [];
  let i = 0;
  for (const a of argExprs) {
    // The count check above guarantees a parameter for each argument
    const p = params[i];
    if (p === undefined) break;
    args.push(argTo(cx, a.pos, checkValue(cx, a, env, p.declared), p.declared));
    i += 1;
  }
  while (i < params.length) {
    const p = params[i];
    if (p !== undefined) args.push(coerceTo({ e: { k: "undef" }, ty: UNDEFINED, rep: "val" }, p.declared));
    i += 1;
  }
  return args;
}

// A call `obj.name(args)` of the function value in property name of obj. The function value is an arrow
// function, which does not use the `this` that JavaScript passes to it.
function checkPropCall(
  cx: Cx,
  e: Expr & { kind: "Call" },
  callee: Expr & { kind: "Member" },
  obj: Checked,
  env: Env,
): Checked {
  const f = memberOf(cx, callee, obj, env);
  if (failed(f)) return errorResult();
  return checkFnCall(cx, f, e.args, e.pos, env);
}

// A call of method name of class cls on obj
function checkClassMethodCall(
  cx: Cx,
  e: Expr & { kind: "Call" },
  callee: Expr & { kind: "Member" },
  obj: Checked,
  cls: ClassSym,
  env: Env,
): Checked {
  const fn = findMethod(cls, callee.name);
  if (fn === undefined) {
    if (findProp(cls.obj, callee.name) !== undefined) return checkPropCall(cx, e, callee, obj, env);
    report(cx, callee.pos, "Property '" + callee.name + "' does not exist on type '" + cls.name + "'.");
    return errorResult();
  }
  if (fn.typeParams.length > 0) {
    report(cx, callee.pos, GENERIC_CALL);
    return errorResult();
  }
  recordCall(cx, fn, e.pos);
  const args = checkCallArgs(cx, e.args, e.pos, env, fn.params.slice(1), fn.required - 1);
  if (args === undefined) return errorResult();
  invalidateCall(cx, env, fn);
  return {
    e: { k: "method", fn: fn, args: [obj.e].concat(args) },
    ty: fn.ret === undefined ? NEVER : fn.ret,
    rep: repOfType(fn.ret),
  };
}

function isPrimitiveType(t: Type): boolean {
  for (const m of t) {
    if (m.k === "arr" || m.k === "map" || m.k === "obj" || m.k === "fn" || m.k === "unknown") return false;
  }
  return true;
}

function mathFunction(name: string): MathFn | undefined {
  if (name === "floor" || name === "sqrt" || name === "abs" || name === "round") return name;
  if (name === "max" || name === "min") return name;
  return undefined;
}

// Whether t accepts undefined. A function with such a return type may end without a value (tsc 5.1 and
// later).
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

// The only argument of a call of an array method, or undefined when the number of arguments is not one
function onlyArg(cx: Cx, e: Expr & { kind: "Call" }, method: string): Expr | undefined {
  if (e.args.length !== 1) {
    report(cx, e.pos, method + " is only supported with exactly one argument (got " + e.args.length + ")");
    return undefined;
  }
  return e.args[0];
}

// Checks that an argument is assignable to its parameter type and converts it to the representation of
// that type
function argTo(cx: Cx, pos: number, r: Checked, param: Type): TExpr {
  if (!assignable(r.ty, param)) {
    report(
      cx,
      pos,
      "Argument of type '" + typeToString(r.ty) + "' is not assignable to parameter of type '" +
        typeToString(param) + "'." + invarianceNote(r.ty, param),
    );
  }
  return coerceTo(r, param);
}

// Array.prototype.includes, pop, concat, slice and fill on an array with element type elem. Returns
// undefined for other methods.
function checkArrayMethod(
  cx: Cx,
  e: Expr & { kind: "Call" },
  callee: Expr & { kind: "Member" },
  obj: Checked,
  elem: Type,
  env: Env,
): Checked | undefined {
  const rep = repOfType(elem);
  const name = callee.name;
  if (name === "includes") {
    if (rep !== "f64" && rep !== "str") {
      report(cx, callee.pos, "includes is only supported on arrays of numbers or strings");
      return errorResult();
    }
    // tsc also accepts a second argument, the position to start the search at
    const a = onlyArg(cx, e, "includes");
    if (a === undefined) return errorResult();
    const search = argTo(cx, a.pos, checkValue(cx, a, env, elem), elem);
    return { e: { k: "arrfn", fn: "includes", elem: rep, args: [obj.e, search] }, ty: BOOLEAN, rep: "bool" };
  }
  if (name === "pop") {
    const args = checkArgs(cx, e, env, obj.e, [], 0, []);
    if (args === undefined) return errorResult();
    invalidateProperty(cx, env, "length");
    invalidateElements(cx, env);
    return { e: { k: "arrfn", fn: "pop", elem: rep, args: args }, ty: union(elem, UNDEFINED), rep: "val" };
  }
  if (name === "forEach") return checkForEach(cx, e, obj, elem, env);
  if (name === "concat") {
    const arrTy = arrayOf(elem);
    const a = onlyArg(cx, e, "concat");
    if (a === undefined) return errorResult();
    const r = checkValue(cx, a, env, arrTy);
    if (!failed(r) && arrayElem(r.ty) === undefined) {
      // tsc also accepts a value of the element type, which concat appends as one element
      report(cx, a.pos, "concat is only supported with an argument of an array type");
      return errorResult();
    }
    const other = argTo(cx, a.pos, r, arrTy);
    return { e: { k: "arrfn", fn: "concat", elem: rep, args: [obj.e, other] }, ty: arrTy, rep: "arr" };
  }
  if (name === "slice") {
    // An omitted end is the length of the array; a position of +Infinity is clamped to it
    const defaults: TExpr[] = [{ k: "num", v: 0 }, { k: "num", v: Infinity }];
    const args = checkArgs(cx, e, env, obj.e, [NUMBER, NUMBER], 0, defaults);
    if (args === undefined) return errorResult();
    return { e: { k: "arrfn", fn: "slice", elem: rep, args: args }, ty: arrayOf(elem), rep: "arr" };
  }
  if (name === "fill") {
    // fill replaces elements and holes below the length, so it creates no holes
    const first = e.args[0];
    if (first === undefined || e.args.length > 3) {
      report(cx, e.pos, "Expected 1-3 arguments, but got " + e.args.length + ".");
      return errorResult();
    }
    const value = argTo(cx, first.pos, checkValue(cx, first, env, elem), elem);
    const rest: Expr & { kind: "Call" } = {
      kind: "Call",
      callee: e.callee,
      args: e.args.slice(1),
      pos: e.pos,
    };
    const defaults: TExpr[] = [{ k: "num", v: 0 }, { k: "num", v: Infinity }];
    const range = checkArgs(cx, rest, env, undefined, [NUMBER, NUMBER], 0, defaults);
    if (range === undefined) return errorResult();
    invalidateElements(cx, env);
    return {
      e: { k: "arrfn", fn: "fill", elem: rep, args: [obj.e, value].concat(range) },
      ty: arrayOf(elem),
      rep: "arr",
    };
  }
  return undefined;
}

// Array.prototype.forEach on an array with element type elem. tsc also accepts a second argument, the
// value of `this` in the callback. The callback may declare fewer parameters than the value, the index
// and the array, and may return a value, which is discarded.
function checkForEach(cx: Cx, e: Expr & { kind: "Call" }, obj: Checked, elem: Type, env: Env): Checked {
  const a = onlyArg(cx, e, "forEach");
  if (a === undefined) return errorResult();
  const params: FnParam[] = [
    { name: "value", type: elem },
    { name: "index", type: NUMBER },
    { name: "array", type: arrayOf(elem) },
  ];
  const expected: Type = [{ k: "fn", params: params, ret: undefined }];
  const r = checkValue(cx, a, env, expected);
  if (failed(r)) return errorResult();
  const ft = onlyFn(r.ty);
  let ok = ft !== undefined && ft.params.length <= params.length;
  if (ft !== undefined) {
    for (let i = 0; i < ft.params.length; i++) {
      const p = ft.params[i];
      const q = params[i];
      if (p === undefined || q === undefined || !typeEquals(p.type, q.type)) ok = false;
    }
  }
  if (ft === undefined || !ok) {
    report(
      cx,
      a.pos,
      "Argument of type '" + typeToString(r.ty) + "' is not assignable to parameter of type '" +
        typeToString(expected) + "'.",
    );
    return errorResult();
  }
  invalidateAll(cx, env);
  return { e: { k: "foreach", elem: repOfType(elem), arr: obj.e, f: r.e, type: ft }, ty: NEVER, rep: "void" };
}

// new Array<T>(len), for an element type T that includes undefined: an array of len holes
export function checkNewArray(
  cx: Cx,
  e: Expr & { kind: "New" },
  env: Env,
  expected: Type | undefined,
): Checked {
  let elem: Type | undefined = undefined;
  if (e.typeArgs !== undefined) {
    const arg = e.typeArgs[0];
    if (e.typeArgs.length !== 1 || arg === undefined) {
      report(cx, e.pos, "Expected 1 type arguments, but got " + e.typeArgs.length + ".");
      return errorResult();
    }
    elem = resolveType(cx, arg);
  } else if (expected !== undefined) {
    elem = arrayElem(expected);
  }
  if (elem === undefined) {
    report(
      cx,
      e.pos,
      "'new Array(length)' needs a type argument or an expected array type (without them, tsc gives it " +
        "the type 'any[]')",
    );
    return errorResult();
  }
  const a = e.args[0];
  if (a === undefined || e.args.length > 1) {
    report(cx, e.pos, "only 'new Array(length)' is supported");
    return errorResult();
  }
  const len = checkExpr(cx, a, env, false);
  if (failed(len)) return errorResult();
  if (!isNumberType(len.ty)) {
    report(cx, a.pos, "the length of 'new Array(length)' must be of type 'number'");
    return errorResult();
  }
  if (!holesAllowed(elem)) {
    report(
      cx,
      e.pos,
      "'new Array(length)' is only supported for element types that include undefined (it creates " +
        "holes, which read as undefined)",
    );
    return errorResult();
  }
  return { e: { k: "newarr", len: len.e, elemType: typeToString(elem) }, ty: arrayOf(elem), rep: "arr" };
}

function checkMethodCall(
  cx: Cx,
  e: Expr & { kind: "Call" },
  callee: Expr & { kind: "Member" },
  env: Env,
): Checked {
  const ctor = cx.ctor;
  const given = ctor !== undefined && isThis(callee.object) && callableBeforeInit(cx, ctor, callee.name)
    ? checkObjectOf(cx, callee.object, env)
    : checkExpr(cx, callee.object, env, false);
  if (failed(given)) return errorResult();
  const obj = withConstraints(given);
  if (hasMember(obj.ty, "param") || (obj !== given && obj.rep === "obj")) {
    return checkPropCall(cx, e, callee, given, env);
  }
  const recvErr = receiverError(obj);
  if (recvErr !== undefined) {
    report(cx, callee.pos, recvErr);
    return errorResult();
  }
  if (obj.rep === "map") return checkMapMethod(cx, e, callee, obj, env);
  const cls = classOf(cx, obj.ty);
  if (cls !== undefined) return checkClassMethodCall(cx, e, callee, obj, cls, env);
  if (obj.rep === "obj") return checkPropCall(cx, e, callee, obj, env);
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
    const a = onlyArg(cx, e, "push");
    if (a === undefined) return errorResult();
    const value = argTo(cx, a.pos, checkValue(cx, a, env, elem), elem);
    invalidateProperty(cx, env, "length");
    invalidateMissingElements(cx, env);
    return {
      e: { k: "push", elem: repOfType(elem), arr: obj.e, value: value },
      ty: NUMBER,
      rep: "f64",
    };
  }
  if (elem !== undefined) {
    const r = checkArrayMethod(cx, e, callee, obj, elem, env);
    if (r !== undefined) return r;
  }
  report(
    cx,
    callee.pos,
    "method '" + callee.name + "' is not supported on type '" + typeToString(widen(obj.ty)) + "'",
  );
  return errorResult();
}
