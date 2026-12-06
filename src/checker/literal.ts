// Array and object literals.

import { Expr } from "../ast.ts";
import { repOfType, TExpr } from "../tir.ts";
import {
  arrayOf,
  assignable,
  boolLit,
  findProp,
  isDiscriminantProperty,
  numLit,
  objToString,
  ObjType,
  strLit,
  Type,
  typeToString,
  UNDEFINED,
  union,
  widen,
} from "../types.ts";
import { Checked, coerceTo, Cx, Env, errorResult, failed, NEVER, report, unparen } from "./context.ts";
import { checkValue } from "./expr.ts";
import { lookup } from "./names.ts";
import { invarianceNote, layoutOf } from "./resolve.ts";

// Element type for an array literal whose contextual type is `expected`. tsc takes the element
// types of the array members of a union; tsac uses the element type only when there is one array
// member.
function contextualElem(expected: Type | undefined): Type | undefined {
  if (expected === undefined) return undefined;
  let elem: Type | undefined = undefined;
  for (const m of expected) {
    if (m.k !== "arr") continue;
    if (elem !== undefined) return undefined;
    elem = m.elem;
  }
  return elem;
}

export function checkArrayLit(
  cx: Cx,
  e: Expr & { kind: "ArrayLit" },
  env: Env,
  expected: Type | undefined,
): Checked {
  const ctxElem = contextualElem(expected);
  const elems: Checked[] = [];
  let acc: Type = NEVER;
  for (const x of e.elems) {
    const r = checkValue(cx, x, env, ctxElem);
    if (ctxElem !== undefined && !assignable(r.ty, ctxElem)) {
      report(
        cx,
        x.pos,
        "Type '" + typeToString(r.ty) + "' is not assignable to type '" + typeToString(ctxElem) + "'." +
          invarianceNote(r.ty, ctxElem),
      );
    }
    acc = union(acc, r.ty);
    elems.push(r);
  }
  if (ctxElem === undefined && e.elems.length === 0) {
    report(
      cx,
      e.pos,
      "an empty array literal needs an expected type, such as a type annotation " +
        "(without one, tsc infers an evolving 'any[]' or 'never[]')",
    );
    return errorResult();
  }
  // All elements failed to check; their errors are already reported
  if (ctxElem === undefined && acc.length === 0) return errorResult();
  // As in tsc, the element type of an array literal is the widened union of the element types
  const elem: Type = ctxElem !== undefined ? ctxElem : widen(acc);
  const out: TExpr[] = [];
  for (const x of elems) out.push(coerceTo(x, elem));
  return {
    e: { k: "arrlit", elem: repOfType(elem), elemType: typeToString(elem), elems: out },
    ty: arrayOf(elem),
    rep: "arr",
  };
}

// An object literal takes its type from the expected type when that has one object member, or when
// the literal values of its discriminant properties select one of several object members; tsc then
// reports properties the type does not have (excess property check) and missing properties. Without
// an expected object type, the literal has a new type with the widened types of its values.
export function checkObjectLit(
  cx: Cx,
  e: Expr & { kind: "ObjectLit" },
  env: Env,
  expected: Type | undefined,
): Checked {
  let ctx: ObjType | undefined = undefined;
  if (expected !== undefined) {
    const objs: ObjType[] = [];
    // An object literal never creates an instance of a class
    for (const m of expected) {
      if (m.k === "obj" && !m.obj.nominal) objs.push(m.obj);
    }
    ctx = objs.length === 1 ? objs[0] : objs.length > 1 ? selectMember(cx, e, expected, objs) : undefined;
    if (objs.length > 1 && ctx === undefined) {
      report(
        cx,
        e.pos,
        "an object literal whose expected type '" + typeToString(expected) + "' has several object members " +
          "must select one of them by literal values of discriminant properties",
      );
      return errorResult();
    }
  }
  const names: string[] = [];
  const values: Checked[] = [];
  let ok = true;
  for (const p of e.props) {
    const target = ctx === undefined ? undefined : findProp(ctx, p.name);
    const dup = names.includes(p.name);
    if (dup) {
      report(cx, p.pos, "An object literal cannot have multiple properties with the same name.");
      ok = false;
    } else if (ctx !== undefined && target === undefined) {
      report(
        cx,
        p.pos,
        "Object literal may only specify known properties, and '" + p.name + "' does not exist in type '" +
          objToString(ctx) + "'.",
      );
      ok = false;
    }
    const r = checkValue(cx, p.value, env, target === undefined ? undefined : target.type);
    if (failed(r)) ok = false;
    if (target !== undefined && !assignable(r.ty, target.type)) {
      report(
        cx,
        p.value.pos,
        "Type '" + typeToString(r.ty) + "' is not assignable to type '" + typeToString(target.type) + "'." +
          invarianceNote(r.ty, target.type),
      );
    }
    names.push(p.name);
    values.push(r);
  }
  if (!ok) return errorResult();
  const own: ObjType = {
    id: cx.nextObjId,
    name: undefined,
    props: [],
    ready: true,
    aliases: [],
    nominal: false,
  };
  cx.nextObjId += 1;
  let i = 0;
  for (const n of names) {
    const r = values[i];
    if (r !== undefined) own.props.push({ name: n, type: widen(r.ty) });
    i += 1;
  }
  let obj = own;
  if (ctx !== undefined) {
    const missing: string[] = [];
    for (const p of ctx.props) {
      if (!names.includes(p.name)) missing.push(p.name);
    }
    if (missing.length === 1) {
      report(
        cx,
        e.pos,
        "Property '" + missing.join("") + "' is missing in type '" + objToString(own) +
          "' but required in type '" + objToString(ctx) + "'.",
      );
    } else if (missing.length > 1) {
      report(
        cx,
        e.pos,
        "Type '" + objToString(own) + "' is missing the following properties from type '" + objToString(ctx) +
          "': " + missing.join(", "),
      );
    }
    obj = ctx;
  } else if (e.props.length === 0) {
    report(
      cx,
      e.pos,
      "an empty object literal is not supported (tsc gives it the type '{}', which accepts every value " +
        "except null and undefined)",
    );
    return errorResult();
  }
  const inits: { field: number; value: TExpr }[] = [];
  i = 0;
  for (const n of names) {
    const r = values[i];
    let field = 0;
    for (const p of obj.props) {
      if (p.name === n && r !== undefined) inits.push({ field: field, value: coerceTo(r, p.type) });
      field += 1;
    }
    i += 1;
  }
  return {
    e: { k: "objlit", layout: layoutOf(obj), inits: inits },
    ty: [{ k: "obj", obj: obj }],
    rep: "obj",
  };
}

// The object member of `expected` that the literal values of the literal's discriminant properties
// select; undefined unless exactly one member remains. The values are judged by their syntax, before
// they are checked against a member's property types.
function selectMember(
  cx: Cx,
  e: Expr & { kind: "ObjectLit" },
  expected: Type,
  objs: ObjType[],
): ObjType | undefined {
  let cands = objs;
  for (const p of e.props) {
    if (!isDiscriminantProperty(expected, p.name)) continue;
    const lit = literalType(cx, p.value);
    if (lit === undefined) continue;
    const next: ObjType[] = [];
    for (const o of cands) {
      const q = findProp(o, p.name);
      if (q !== undefined && assignable(lit, q.type)) next.push(o);
    }
    cands = next;
  }
  return cands.length === 1 ? cands[0] : undefined;
}

// The type of a literal: a string, a number with an optional minus sign, a boolean or undefined
function literalType(cx: Cx, e: Expr): Type | undefined {
  const u = unparen(e);
  if (u.kind === "Str") return strLit(u.value);
  if (u.kind === "Num") return numLit(u.value);
  if (u.kind === "Bool") return boolLit(u.value);
  if (u.kind === "Unary" && u.op === "-") {
    const n = unparen(u.operand);
    if (n.kind === "Num") return numLit(-n.value);
  }
  if (u.kind === "Ident" && u.name === "undefined" && lookup(cx, u.name) === undefined) return UNDEFINED;
  return undefined;
}
