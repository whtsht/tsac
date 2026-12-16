import { Expr } from "../ast.ts";
import { elemRepOfType, elemValueRep, Rep, TExpr } from "../tir.ts";
import {
  arrayAssignable,
  arrayElem,
  arrayOf,
  assignable,
  boolLit,
  findProp,
  isDiscriminantProperty,
  Member,
  numLit,
  objToString,
  ObjType,
  onlyMap,
  onlyTuples,
  strLit,
  Type,
  typeToString,
  UNDEFINED,
  union,
  widen,
} from "../types.ts";
import {
  acceptsUndefined,
  Checked,
  coerce,
  coerceTo,
  Cx,
  Env,
  errorResult,
  failed,
  NEVER,
  report,
  unparen,
} from "./context.ts";
import { onlyArrayElem } from "./env.ts";
import { checkValue } from "./expr.ts";
import { lookup } from "./names.ts";
import { checkAssignable, layoutOf } from "./resolve.ts";

// The operand of `as const` keeps the literal types of the literals in it, as in TypeScript's const
// assertion. An array literal without spread gets the readonly tuple type of its elements' types. With spread
// the literal gets the array type of the union of its elements' types.
export function checkConst(cx: Cx, e: Expr, env: Env): Checked {
  const u = unparen(e);
  if (u.kind === "ArrayLit") return checkArrayLit(cx, u, env, undefined, true);
  if (u.kind === "ObjectLit") return checkObjectLit(cx, u, env, undefined, true);
  return checkValue(cx, e, env, undefined);
}

// An element of an array literal; spread is the element type of the array that `...r` spreads.
interface ArrayItem {
  r: Checked;
  spread: Type | undefined;
  pos: number;
}

// A spread and the rest of an array pattern read the elements with the array iterator (ECMA-262
// %ArrayIteratorPrototype%.next), which reads a hole as undefined. r is a new array that holds elements copied
// from an array whose element type includes undefined; an array of any other element type has no holes.
function fillHoles(r: Checked, elem: Rep): Checked {
  return { e: { k: "arrfn", fn: "fillholes", elem: elem, args: [r.e] }, ty: r.ty, rep: r.rep };
}

export function checkArrayRest(cx: Cx, e: Expr & { kind: "ArrayRest" }, env: Env): Checked {
  const r = checkValue(cx, e.expr, env, undefined);
  const elem = failed(r) ? undefined : arrayElem(r.ty);
  return elem !== undefined && acceptsUndefined(elem) ? fillHoles(r, elemRepOfType(elem)) : r;
}

// The tuple member of the expected type that an array literal of n elements without spread is checked
// against, as TypeScript's contextual typing selects a member of a union of tuple types by arity.
function tupleContext(expected: Type, n: number): (Member & { k: "arr" }) | undefined {
  for (const m of expected) {
    if (m.k === "arr" && m.tuple !== undefined && m.tuple.length === n) return m;
  }
  return undefined;
}

// An array literal with spread elements, `[a, ...b, c]`, is the concatenation of its segments, as
// TypeScript's ES5 transform lowers it (`__spreadArray`): `[a].concat(b, [c])`. A segment is a spread
// array, or the elements between spreads, and the result is a new array even for `[...b]`.
export function checkArrayLit(
  cx: Cx,
  e: Expr & { kind: "ArrayLit" },
  env: Env,
  expected: Type | undefined,
  constant: boolean,
): Checked {
  let spreads = false;
  for (const x of e.elems) {
    if (x.kind === "Spread") spreads = true;
  }
  const tuple = expected === undefined || spreads || constant
    ? undefined
    : tupleContext(expected, e.elems.length);
  if (expected !== undefined && !spreads && !constant && tuple === undefined && onlyTuples(expected)) {
    const lengths: string[] = [];
    for (const m of expected) {
      lengths.push("" + (m.k === "arr" && m.tuple !== undefined ? m.tuple.length : 0));
    }
    report(
      cx,
      e.pos,
      "Source has " + e.elems.length + " element(s) but target requires " + lengths.join(" or ") + ".",
    );
    return errorResult();
  }
  const ctxElem = tuple !== undefined
    ? tuple.elem
    : expected === undefined
    ? undefined
    : onlyArrayElem(expected);
  const items: ArrayItem[] = [];
  let acc: Type = NEVER;
  let spreadAcc: Type = NEVER;
  const elemTypes: Type[] = [];
  for (const x of e.elems) {
    if (x.kind === "Spread") {
      const given = checkValue(cx, x.expr, env, ctxElem === undefined ? undefined : arrayOf(ctxElem));
      const set = failed(given) || given.ty.length !== 1 ? undefined : onlyMap(given.ty);
      const r: Checked = set !== undefined && set.set
        ? {
          e: { k: "mapfn", fn: "toarr", args: [given.e], stringKeys: false },
          ty: arrayOf(set.key),
          rep: "arr",
        }
        : given;
      const elem = failed(r) ? NEVER : arrayElem(r.ty);
      if (!failed(r) && elem === undefined) {
        report(
          cx,
          x.pos,
          "Spread syntax is only supported on arrays, but the type is '" + typeToString(widen(r.ty)) + "'.",
        );
      }
      if (ctxElem !== undefined && elem !== undefined) checkAssignable(cx, x.pos, elem, ctxElem);
      if (elem !== undefined) spreadAcc = union(spreadAcc, elem);
      items.push({ r: r, spread: elem, pos: x.pos });
    } else {
      const ctx = tuple?.tuple?.[items.length] ?? ctxElem;
      const r = constant ? checkConst(cx, x, env) : checkValue(cx, x, env, ctx);
      if (ctx !== undefined) checkAssignable(cx, x.pos, r.ty, ctx);
      acc = union(acc, r.ty);
      elemTypes.push(r.ty);
      items.push({ r: r, spread: undefined, pos: x.pos });
    }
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
  if (ctxElem === undefined && acc.length === 0 && spreadAcc.length === 0) return errorResult();
  // The element types of a spread array are declared types, which widening a literal does not change.
  const elem: Type = ctxElem !== undefined ? ctxElem : union(constant ? acc : widen(acc), spreadAcc);
  const rep = elemRepOfType(elem);
  // A tuple that is not assignable to the array of its elem (its element types differ, or it is readonly) is
  // marked at run time, so that the check of 'as' to an array type rejects it as the checker does. Its copies
  // (spread, slice, concat) are arrays.
  const constTuple: (Member & { k: "arr" }) | undefined = constant && !spreads
    ? { k: "arr", elem: elem, tuple: elemTypes, readonly: true }
    : undefined;
  const tupleMember = tuple ?? constTuple;
  const marked = tupleMember !== undefined && !arrayAssignable(tupleMember, tupleMember.elem);
  const elemType = typeToString(elem);
  const literal = (elems: TExpr[]): TExpr => ({
    k: "arrlit",
    elem: rep,
    elemType: elemType,
    tuple: marked,
    elems: elems,
  });
  const segments: TExpr[] = [];
  let run: TExpr[] = [];
  let holey = false;
  for (const item of items) {
    if (item.spread === undefined) {
      run.push(coerce(item.r, elemValueRep(rep)));
      continue;
    }
    if (failed(item.r) || !assignable(item.spread, elem)) return errorResult();
    if (elemRepOfType(item.spread) !== rep) {
      report(
        cx,
        item.pos,
        "Spreading an array of '" + typeToString(item.spread) + "' into an array of '" + typeToString(elem) +
          "' is not supported (the elements have different representations).",
      );
      return errorResult();
    }
    if (acceptsUndefined(item.spread)) holey = true;
    if (run.length > 0) segments.push(literal(run));
    run = [];
    segments.push(item.r.e);
  }
  if (run.length > 0) segments.push(literal(run));
  let out: TExpr = segments[0] ?? literal([]);
  const only = items[0];
  if (segments.length === 1 && only !== undefined && only.spread !== undefined) {
    out = {
      k: "arrcopy",
      fn: "slice",
      elemType: elemType,
      args: [out, { k: "num", v: 0 }, { k: "num", v: Infinity }],
    };
  }
  for (let i = 1; i < segments.length; i++) {
    const next = segments[i];
    if (next !== undefined) out = { k: "arrcopy", fn: "concat", elemType: elemType, args: [out, next] };
  }
  const arr: Checked = { e: out, ty: tupleMember !== undefined ? [tupleMember] : arrayOf(elem), rep: "arr" };
  return holey ? fillHoles(arr, rep) : arr;
}

export function checkObjectLit(
  cx: Cx,
  e: Expr & { kind: "ObjectLit" },
  env: Env,
  expected: Type | undefined,
  constant: boolean,
): Checked {
  let ctx: ObjType | undefined = undefined;
  if (expected !== undefined) {
    const objs: ObjType[] = [];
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
    const r = constant
      ? checkConst(cx, p.value, env)
      : checkValue(cx, p.value, env, target === undefined ? undefined : target.type);
    if (failed(r)) ok = false;
    if (target !== undefined) checkAssignable(cx, p.value.pos, r.ty, target.type);
    names.push(p.name);
    values.push(r);
  }
  if (!ok) return errorResult();
  const own: ObjType = {
    id: cx.nextObjId,
    name: undefined,
    props: [],
    typeArgs: [],
    generic: undefined,
    ready: true,
    aliases: [],
    nominal: false,
    base: undefined,
  };
  cx.nextObjId += 1;
  let i = 0;
  for (const n of names) {
    const r = values[i];
    if (r !== undefined) own.props.push({ name: n, type: constant ? r.ty : widen(r.ty), method: false });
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
    e: { k: "objlit", layout: layoutOf(cx, obj), inits: inits, stack: false },
    ty: [{ k: "obj", obj: obj }],
    rep: "obj",
  };
}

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
