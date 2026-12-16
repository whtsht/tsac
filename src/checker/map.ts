import { Expr } from "../ast.ts";
import { MapFn, mapFnRep, repOfType, TExpr } from "../tir.ts";
import {
  arrayElem,
  assignable,
  BOOLEAN,
  MapArgs,
  mapOf,
  NUMBER,
  onlyMap,
  setOf,
  STRING,
  Type,
  typeEquals,
  typeToString,
  UNDEFINED,
  union,
  widen,
} from "../types.ts";
import { arityOk, Checked, coerce, coerceTo, Cx, Env, errorResult, failed, report } from "./context.ts";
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

function expectedMap(expected: Type | undefined, set: boolean): MapArgs | undefined {
  const m = expected === undefined ? undefined : onlyMap(expected);
  return m !== undefined && m.set === set ? m : undefined;
}

export function checkNew(cx: Cx, e: Expr & { kind: "New" }, env: Env, expected: Type | undefined): Checked {
  const b = lookup(cx, e.callee);
  if (b !== undefined && b.k === "class") return checkNewClass(cx, e, b.cls, env);
  if (e.callee === "Array" && b === undefined) return checkNewArray(cx, e, env, expected);
  if (e.callee === "Set" && b === undefined) return checkNewSet(cx, e, env, expected);
  if (e.callee !== "Map" || b !== undefined) {
    report(cx, e.pos, "'new' is only supported with classes and the built-in Map, Set and Array");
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
  if (!arityOk(cx, e.pos, e.args.length, 0, 1)) return errorResult();
  const a = e.args[0];
  if (a === undefined) {
    if (m === undefined) m = expectedMap(expected, false);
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
  if (src === undefined || src.set) {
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

// `new Set()`, `new Set<T>()`, and `new Set(iterable)` for an array, a string or a Set to copy.
function checkNewSet(cx: Cx, e: Expr & { kind: "New" }, env: Env, expected: Type | undefined): Checked {
  let declared: Type | undefined = undefined;
  if (e.typeArgs !== undefined) {
    const elem = e.typeArgs[0];
    if (e.typeArgs.length !== 1 || elem === undefined) {
      report(cx, e.pos, "Expected 1 type arguments, but got " + e.typeArgs.length + ".");
      return errorResult();
    }
    declared = onlyMap(
      resolveType(cx, { kind: "TRef", name: "Set", qualifier: undefined, args: [elem], pos: e.pos }),
    )?.key;
  }
  if (!arityOk(cx, e.pos, e.args.length, 0, 1)) return errorResult();
  const a = e.args[0];
  if (a === undefined) {
    const m = declared !== undefined
      ? { key: declared, value: UNDEFINED, set: true }
      : expectedMap(expected, true);
    if (m === undefined) {
      report(
        cx,
        e.pos,
        "'new Set()' needs a type argument or an expected Set type (without them, tsc gives it the type " +
          "'Set<unknown>')",
      );
      return errorResult();
    }
    return mapExpr("new", [], m, setOf(m.key));
  }
  const r = checkExpr(cx, a, env, false);
  if (failed(r)) return errorResult();
  const src = r.ty.length === 1 ? onlyMap(r.ty) : undefined;
  const elem = src !== undefined ? (src.set ? src.key : undefined) : arrayElem(r.ty) ??
    (r.rep === "str" ? STRING : undefined);
  if (elem === undefined) {
    report(
      cx,
      a.pos,
      "'new Set(...)' is only supported with an array, a string or a Set (got '" + typeToString(r.ty) + "')",
    );
    return errorResult();
  }
  const key = declared ?? (src !== undefined ? elem : widen(elem));
  if (!typeEquals(key, STRING) && !typeEquals(key, NUMBER)) {
    report(
      cx,
      a.pos,
      "Set elements must be of type 'string' or 'number' (got '" + typeToString(key) + "')",
    );
    return errorResult();
  }
  const m: MapArgs = { key: key, value: UNDEFINED, set: true };
  if (src !== undefined) {
    if (!typeEquals(elem, key)) {
      report(cx, a.pos, "the Set to copy must have the type '" + typeToString(setOf(key)) + "'");
      return errorResult();
    }
    return mapExpr("copy", [r.e], m, setOf(key));
  }
  if (!assignable(elem, key)) {
    report(
      cx,
      a.pos,
      "Argument of type '" + typeToString(r.ty) + "' is not assignable to parameter of type 'Iterable<" +
        typeToString(key) + ">'.",
    );
    return errorResult();
  }
  return mapExpr(r.rep === "str" ? "fromstr" : "fromarr", [r.e], m, setOf(key));
}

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
  const methods = m.set ? ["add", "has", "delete"] : ["get", "set", "has", "delete"];
  if (!m.set && (name === "keys" || name === "values")) {
    report(cx, callee.pos, "'" + name + "()' is only supported as the iterated expression of for-of");
    return errorResult();
  }
  if (!methods.includes(name)) {
    report(cx, callee.pos, "method '" + name + "' is not supported on type '" + typeToString(obj.ty) + "'");
    return errorResult();
  }
  const count = !m.set && name === "set" ? 2 : 1;
  if (!arityOk(cx, e.pos, e.args.length, count, count)) return errorResult();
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
  if (name === "add") args.push({ k: "undef" });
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
  if (name === "set" || name === "add") return mapExpr("set", args, m, obj.ty);
  return mapExpr("delete", args, m, BOOLEAN);
}
