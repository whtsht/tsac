// Maps: `new Map` and the methods get, set, has and delete. checkNew also dispatches `new` of classes and
// of Array.

import { Expr } from "../ast.ts";
import { MapFn, mapFnRep, repOfType, TExpr } from "../tir.ts";
import {
  assignable,
  BOOLEAN,
  MapArgs,
  mapOf,
  onlyMap,
  STRING,
  Type,
  typeEquals,
  typeToString,
  UNDEFINED,
  union,
} from "../types.ts";
import { Checked, coerce, coerceTo, Cx, Env, errorResult, failed, report } from "./context.ts";
import { invalidateProperty } from "./env.ts";
import { checkNewArray } from "./call.ts";
import { checkNewClass } from "./class.ts";
import { checkExpr, checkValue } from "./expr.ts";
import { lookup } from "./names.ts";
import { invarianceNote, resolveType } from "./resolve.ts";

function mapExpr(fn: MapFn, args: TExpr[], m: MapArgs, ty: Type): Checked {
  return {
    e: { k: "mapfn", fn: fn, args: args, stringKeys: typeEquals(m.key, STRING) },
    ty: ty,
    rep: mapFnRep(fn),
  };
}

// `new Map<K, V>()`, `new Map()` and `new Map(src)`. tsc gives `new Map()` without type arguments the
// type `Map<any, any>` (the first construct signature of MapConstructor), which is assignable to every
// Map type; tsac gives it the Map type expected by its location and rejects it where none is expected.
// `new Map(src)` copies a map: tsc infers the type arguments from src, which tsac requires to be a Map
// of the result type.
export function checkNew(cx: Cx, e: Expr & { kind: "New" }, env: Env, expected: Type | undefined): Checked {
  const b = lookup(cx, e.callee);
  if (b !== undefined && b.k === "class") return checkNewClass(cx, e, b.cls, env);
  if (e.callee === "Array" && b === undefined) return checkNewArray(cx, e, env, expected);
  if (e.callee !== "Map" || b !== undefined) {
    report(cx, e.pos, "'new' is only supported with classes and the built-in Map and Array");
    return errorResult();
  }
  let m: MapArgs | undefined = undefined;
  if (e.typeArgs !== undefined) {
    const key = e.typeArgs[0];
    const value = e.typeArgs[1];
    if (e.typeArgs.length !== 2 || key === undefined || value === undefined) {
      report(cx, e.pos, "Expected 2 type arguments, but got " + e.typeArgs.length + ".");
      return errorResult();
    }
    m = onlyMap(resolveType(cx, { kind: "TMap", key: key, value: value, pos: e.pos }));
  }
  if (e.args.length > 1) {
    report(cx, e.pos, "Expected 0-1 arguments, but got " + e.args.length + ".");
    return errorResult();
  }
  const a = e.args[0];
  if (a === undefined) {
    if (m === undefined && expected !== undefined) m = onlyMap(expected);
    if (m === undefined) {
      report(
        cx,
        e.pos,
        "'new Map()' needs type arguments or an expected Map type (without them, tsc gives it the type " +
          "'Map<any, any>')",
      );
      return errorResult();
    }
    return mapExpr("new", [], m, mapOf(m.key, m.value));
  }
  const r = checkExpr(cx, a, env, false);
  if (failed(r)) return errorResult();
  const src = r.ty.length === 1 ? onlyMap(r.ty) : undefined;
  if (src === undefined) {
    report(
      cx,
      a.pos,
      "'new Map(...)' is only supported with a Map to copy (got '" + typeToString(r.ty) + "')",
    );
    return errorResult();
  }
  if (m !== undefined && !typeEquals(r.ty, mapOf(m.key, m.value))) {
    report(
      cx,
      a.pos,
      "the Map to copy must have the type '" + typeToString(mapOf(m.key, m.value)) + "' (got '" +
        typeToString(r.ty) + "')",
    );
    return errorResult();
  }
  return mapExpr("copy", [r.e], src, r.ty);
}

// A method call on obj, whose members are all Map types
export function checkMapMethod(
  cx: Cx,
  e: Expr & { kind: "Call" },
  callee: Expr & { kind: "Member" },
  obj: Checked,
  env: Env,
): Checked {
  const m = onlyMap(obj.ty);
  if (m === undefined) {
    report(cx, callee.pos, "method calls on a union of Map types are not supported");
    return errorResult();
  }
  const name = callee.name;
  if (name === "keys" || name === "values") {
    report(cx, callee.pos, "'" + name + "()' is only supported as the iterated expression of for-of");
    return errorResult();
  }
  if (name !== "get" && name !== "set" && name !== "has" && name !== "delete") {
    report(cx, callee.pos, "method '" + name + "' is not supported on type '" + typeToString(obj.ty) + "'");
    return errorResult();
  }
  const count = name === "set" ? 2 : 1;
  if (e.args.length !== count) {
    report(cx, e.pos, "Expected " + count + " arguments, but got " + e.args.length + ".");
    return errorResult();
  }
  const k = e.args[0];
  if (k === undefined) return errorResult();
  const key = checkExpr(cx, k, env, false);
  if (!failed(key) && !assignable(key.ty, m.key)) {
    report(
      cx,
      k.pos,
      "Argument of type '" + typeToString(key.ty) + "' is not assignable to parameter of type '" +
        typeToString(m.key) + "'.",
    );
  }
  const args: TExpr[] = [obj.e, coerceTo(key, m.key)];
  if (name === "get") return mapExpr("get", args, m, union(m.value, UNDEFINED));
  if (name === "has") return mapExpr("has", args, m, BOOLEAN);
  if (name === "set") {
    const v = e.args[1];
    if (v === undefined) return errorResult();
    const value = checkValue(cx, v, env, m.value);
    if (!failed(value) && !assignable(value.ty, m.value)) {
      report(
        cx,
        v.pos,
        "Argument of type '" + typeToString(value.ty) + "' is not assignable to parameter of type '" +
          typeToString(m.value) + "'." + invarianceNote(value.ty, m.value),
      );
    }
    const stored: Checked = { e: coerceTo(value, m.value), ty: m.value, rep: repOfType(m.value) };
    args.push(coerce(stored, "val"));
  }
  invalidateProperty(cx, env, "size");
  if (name === "set") return mapExpr("set", args, m, obj.ty);
  return mapExpr("delete", args, m, BOOLEAN);
}
