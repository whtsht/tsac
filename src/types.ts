import { numberToString } from "./sys.ts";

export type Member =
  | { k: "num"; lit: number | undefined }
  | { k: "bool"; lit: boolean }
  | { k: "str"; lit: string | undefined }
  | { k: "sym" }
  | { k: "arr"; elem: Type; tuple: Type[] | undefined; readonly: boolean }
  | { k: "map"; key: Type; value: Type; set: boolean }
  | { k: "obj"; obj: ObjType }
  | { k: "fn"; params: FnParam[]; rest: boolean; ret: Type | undefined }
  | { k: "null" }
  | { k: "undef" }
  | { k: "unknown" }
  | { k: "param"; param: TypeParamInfo };

type MemberKind =
  | "num"
  | "bool"
  | "str"
  | "sym"
  | "arr"
  | "map"
  | "obj"
  | "fn"
  | "null"
  | "undef"
  | "unknown"
  | "param";

export interface TypeParamInfo {
  name: string;
  id: number;
  constraint: Type | undefined;
  default: Type | undefined;
}

export type Type = Member[];

// A tuple type `[A, B]` is an arr member whose elem is the union of its elements' types and whose tuple holds
// the elements' types. As in TypeScript's emit, a tuple is an array at run time: it has the representation
// of an array of its elem. A tuple keeps the type of each position: it is assignable to an array type only
// when each element type is the array's element type (arrayAssignable), and the checker rejects writes to its
// elements and to its length. A readonly tuple, which `as const` gives an array literal as in TypeScript, is not
// assignable to an array type or to a mutable tuple type, so that no mutable alias can change it.

// The type of an optional parameter includes undefined. When a function type's rest is true, its last
// parameter is a rest parameter of an array type, which is optional.
export interface FnParam {
  name: string;
  type: Type;
  optional: boolean;
}

export interface Prop {
  name: string;
  type: Type;
  method: boolean;
}

export interface TypeAlias {
  name: string;
  type: Type;
}

export interface ObjType {
  id: number;
  name: string | undefined;
  props: Prop[];
  ready: boolean;
  aliases: TypeAlias[];
  nominal: boolean;
  base: ObjType | undefined;
  typeArgs: Type[];
  generic: ObjType | undefined;
}

export function derivesFrom(s: ObjType, t: ObjType): boolean {
  let c: ObjType | undefined = s;
  while (c !== undefined) {
    if (c === t) return true;
    c = c.base;
  }
  return false;
}

export function findProp(o: ObjType, name: string): Prop | undefined {
  for (const p of o.props) {
    if (p.name === name) return p;
  }
  return undefined;
}

interface Assumption {
  a: ObjType;
  b: ObjType;
  rel: string;
}

const assumptions: Assumption[] = [];

function assumed(a: ObjType, b: ObjType, rel: string): boolean {
  for (const x of assumptions) {
    if (x.a === a && x.b === b && x.rel === rel) return true;
  }
  return false;
}

function objRelated(s: ObjType, t: ObjType, rel: string): boolean {
  if (s === t || assumed(s, t, rel)) return true;
  if (s.nominal || t.nominal) return rel !== "same" && derivesFrom(s, t);
  if (!s.ready || !t.ready) return false;
  if (rel === "same" && s.props.length !== t.props.length) return false;
  assumptions.push({ a: s, b: t, rel: rel });
  let ok = true;
  for (const p of t.props) {
    const q = findProp(s, p.name);
    if (q === undefined) ok = false;
    else if (rel === "covariant") ok = assignableCovariant(q.type, p.type);
    else ok = typeEquals(q.type, p.type);
    if (!ok) break;
  }
  assumptions.pop();
  return ok;
}

export function assignableCovariant(s: Type, t: Type): boolean {
  for (const m of s) {
    let ok = false;
    for (const x of t) {
      if (m.k === "obj" && x.k === "obj") {
        if (objRelated(m.obj, x.obj, "covariant")) ok = true;
      } else if (memberAssignable(m, [x])) {
        ok = true;
      }
    }
    if (!ok) return false;
  }
  return true;
}

export type Narrowing =
  | { k: "none" }
  | { k: "ref"; key: string; declared: Type; how: Narrow }
  | { k: "not"; n: Narrowing }
  | { k: "and"; l: Narrowing; r: Narrowing }
  | { k: "or"; l: Narrowing; r: Narrowing }
  | { k: "both"; a: Narrowing; b: Narrowing }
  | { k: "alias"; n: Narrowing };

export type Narrow =
  | { k: "eq"; value: Type; isEq: boolean }
  | { k: "typeof"; name: string; isEq: boolean }
  | { k: "instanceof"; cls: ObjType; isEq: boolean }
  | { k: "isarray"; isEq: boolean }
  | { k: "truthy"; truthy: boolean }
  | { k: "clause"; types: Type[]; start: number; end: number }
  | { k: "disc"; prop: string; how: Narrow };

export function negateNarrow(n: Narrow): Narrow {
  switch (n.k) {
    case "eq":
      return { k: "eq", value: n.value, isEq: !n.isEq };
    case "typeof":
      return { k: "typeof", name: n.name, isEq: !n.isEq };
    case "instanceof":
      return { k: "instanceof", cls: n.cls, isEq: !n.isEq };
    case "isarray":
      return { k: "isarray", isEq: !n.isEq };
    case "truthy":
      return { k: "truthy", truthy: !n.truthy };
    case "clause":
      return n;
    case "disc":
      return { k: "disc", prop: n.prop, how: negateNarrow(n.how) };
  }
}

export function applyNarrow(t: Type, n: Narrow): Type {
  switch (n.k) {
    case "eq":
      return narrowByEquality(t, n.value, n.isEq);
    case "typeof":
      return narrowByTypeof(t, n.name, n.isEq);
    case "instanceof":
      return narrowByInstanceof(t, n.cls, n.isEq);
    case "isarray":
      return narrowByIsArray(t, n.isEq);
    case "truthy":
      return narrowByTruthiness(t, n.truthy);
    case "clause":
      return narrowBySwitch(t, n.types, n.start, n.end);
    case "disc":
      return narrowByDiscriminant(t, n.prop, n.how);
  }
}

export function propertyType(t: Type, name: string): Type | undefined {
  let out: Type = [];
  for (const m of t) {
    if (m.k !== "obj") return undefined;
    const p = findProp(m.obj, name);
    if (p === undefined) return undefined;
    out = union(out, p.type);
  }
  return out;
}

export function isLiteralTypeTsc(t: Type): boolean {
  if (t.length === 0) return false;
  for (const m of t) {
    if (!isUnitMember(m)) return false;
  }
  return true;
}

function isUnitMember(m: Member): boolean {
  return m.k === "bool" || m.k === "null" || m.k === "undef" || isLiteralMember(m);
}

export function isDiscriminantProperty(t: Type, name: string): boolean {
  if (t.length < 2) return false;
  let first: Type | undefined = undefined;
  let uniform = true;
  let literal = false;
  for (const m of t) {
    if (m.k !== "obj") continue;
    const p = findProp(m.obj, name);
    if (p === undefined) continue;
    if (first === undefined) first = p.type;
    else if (!typeEquals(first, p.type)) uniform = false;
    if (isLiteralTypeTsc(p.type)) literal = true;
  }
  return !uniform && literal;
}

function narrowByDiscriminant(t: Type, prop: string, how: Narrow): Type {
  const whole = propertyType(t, prop);
  if (whole === undefined) return t;
  const narrowed = applyNarrow(whole, how);
  const out: Member[] = [];
  for (const m of t) {
    if (m.k !== "obj") continue;
    const p = findProp(m.obj, prop);
    if (p === undefined || p.type.length === 0 || narrowed.length === 0) continue;
    if (typesComparable(narrowed, p.type)) out.push(m);
  }
  return out;
}

export function typesComparable(a: Type, b: Type): boolean {
  for (const x of a) {
    for (const y of b) {
      if (membersComparable(x, y)) return true;
    }
  }
  return false;
}

function narrowBySwitch(t: Type, types: Type[], start: number, end: number): Type {
  const clauseTypes = types.slice(start, end);
  let hasDefault = start === end;
  let disc: Type = [];
  for (const c of clauseTypes) {
    if (c.length === 0) hasDefault = true;
    disc = union(disc, c);
  }
  const caseType: Type = disc.length === 0 ? [] : narrowByEquality(t, disc, true);
  if (!hasDefault) return caseType;
  const defaultType: Member[] = [];
  for (const m of t) {
    let matched = false;
    if (isUnitMember(m)) {
      for (const c of types) {
        const only = c[0];
        if (c.length === 1 && only !== undefined && memberEquals(only, m)) matched = true;
      }
    }
    if (!matched) defaultType.push(m);
  }
  return union(caseType, defaultType);
}

export function isExhaustiveSwitch(t: Type, types: Type[]): boolean {
  if (!isLiteralTypeTsc(t) || types.length === 0) return false;
  for (const c of types) {
    if (c.length > 1 || (c.length === 1 && !isLiteralTypeTsc(c))) return false;
  }
  for (const m of t) {
    let found = false;
    for (const c of types) {
      const only = c[0];
      if (only !== undefined && memberEquals(only, m)) found = true;
    }
    if (!found) return false;
  }
  return true;
}

export const NUMBER: Type = [{ k: "num", lit: undefined }];
export const BOOLEAN: Type = [{ k: "bool", lit: false }, { k: "bool", lit: true }];
export const STRING: Type = [{ k: "str", lit: undefined }];
export const SYMBOL: Type = [{ k: "sym" }];

export function numLit(v: number): Type {
  return [{ k: "num", lit: v === 0 ? 0 : v }];
}

export function boolLit(v: boolean): Type {
  return [{ k: "bool", lit: v }];
}

export function strLit(v: string): Type {
  return [{ k: "str", lit: v }];
}

export const UNDEFINED: Type = [{ k: "undef" }];
export const NULL: Type = [{ k: "null" }];
export const UNKNOWN: Type = [{ k: "unknown" }];

export const TYPEOF_RESULT: Type = [
  { k: "str", lit: "string" },
  { k: "str", lit: "number" },
  { k: "str", lit: "bigint" },
  { k: "str", lit: "boolean" },
  { k: "str", lit: "symbol" },
  { k: "str", lit: "undefined" },
  { k: "str", lit: "object" },
  { k: "str", lit: "function" },
];

export function arrayOf(elem: Type): Type {
  return [{ k: "arr", elem: elem, tuple: undefined, readonly: false }];
}

// Whether an array or tuple type is assignable to the array type `elem[]`. zelk keeps arrays invariant, so
// that a write through one type cannot put a value of another type where the other type reads it. A tuple
// is assignable only when each of its element types is elem, so that a write through the array keeps the
// type of every position. tsc relates a tuple to the array of the union of its element types. A readonly
// tuple is not assignable to a mutable array, as in tsc.
export function arrayAssignable(m: Member & { k: "arr" }, elem: Type): boolean {
  if (m.readonly || !typeEquals(m.elem, elem)) return false;
  for (const e of m.tuple ?? []) {
    if (!typeEquals(e, elem)) return false;
  }
  return true;
}

export function hasTuple(t: Type): boolean {
  for (const m of t) {
    if (m.k === "arr" && m.tuple !== undefined) return true;
  }
  return false;
}

// Whether the type has members and all of them are tuple types.
export function onlyTuples(t: Type): boolean {
  if (t.length === 0) return false;
  for (const m of t) {
    if (m.k !== "arr" || m.tuple === undefined) return false;
  }
  return true;
}

export function tupleOf(elems: Type[], readonly: boolean): Type {
  let elem: Type = [];
  for (const e of elems) elem = union(elem, e);
  return [{ k: "arr", elem: elem, tuple: elems, readonly: readonly }];
}

export function arrayElem(t: Type): Type | undefined {
  const only = t[0];
  if (t.length !== 1 || only === undefined || only.k !== "arr") return undefined;
  return only.elem;
}

export function mapOf(key: Type, value: Type): Type {
  return [{ k: "map", key: key, value: value, set: false }];
}

// A Set<T> is a map member whose value type is undefined, as QuickJS keeps Map and Set in one record kind
// that its `magic` argument tells apart.
export function setOf(elem: Type): Type {
  return [{ k: "map", key: elem, value: UNDEFINED, set: true }];
}

export interface MapArgs {
  key: Type;
  value: Type;
  set: boolean;
}

export function onlyMap(t: Type): MapArgs | undefined {
  let found: MapArgs | undefined = undefined;
  for (const m of t) {
    if (m.k !== "map") continue;
    if (found !== undefined) return undefined;
    found = { key: m.key, value: m.value, set: m.set };
  }
  return found;
}

function memberOrder(m: Member): number {
  if (m.k === "bool") return m.lit ? 1 : 0;
  if (m.k === "num") return m.lit === undefined ? 2 : 3;
  if (m.k === "str") return m.lit === undefined ? 4 : 5;
  if (m.k === "sym") return 6;
  if (m.k === "arr") return 7;
  if (m.k === "map") return 8;
  if (m.k === "obj") return 9;
  if (m.k === "fn") return 10;
  if (m.k === "null") return 11;
  if (m.k === "undef") return 12;
  if (m.k === "param") return 13;
  return 14;
}

function memberEquals(a: Member, b: Member): boolean {
  if (a.k === "num" && b.k === "num") return a.lit === b.lit;
  if (a.k === "bool" && b.k === "bool") return a.lit === b.lit;
  if (a.k === "str" && b.k === "str") return a.lit === b.lit;
  if (a.k === "arr" && b.k === "arr") {
    return a.readonly === b.readonly && typeEquals(a.elem, b.elem) && tuplesEqual(a.tuple, b.tuple);
  }
  if (a.k === "map" && b.k === "map") {
    return a.set === b.set && typeEquals(a.key, b.key) && typeEquals(a.value, b.value);
  }
  if (a.k === "obj" && b.k === "obj") return objRelated(a.obj, b.obj, "same");
  if (a.k === "fn" && b.k === "fn") return fnEquals(a, b);
  if (a.k === "param" && b.k === "param") return a.param.id === b.param.id;
  return a.k === b.k && (a.k === "null" || a.k === "undef" || a.k === "unknown" || a.k === "sym");
}

function tuplesEqual(a: Type[] | undefined, b: Type[] | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x === undefined || y === undefined || !typeEquals(x, y)) return false;
  }
  return true;
}

function fnEquals(a: Member & { k: "fn" }, b: Member & { k: "fn" }): boolean {
  if (a.params.length !== b.params.length || a.rest !== b.rest) return false;
  for (let i = 0; i < a.params.length; i++) {
    const p = a.params[i];
    const q = b.params[i];
    if (p === undefined || q === undefined || p.optional !== q.optional || !typeEquals(p.type, q.type)) {
      return false;
    }
  }
  const r = a.ret;
  const t = b.ret;
  if (r === undefined || t === undefined) return r === t;
  return typeEquals(r, t);
}

function isBaseMember(m: Member): boolean {
  return (m.k === "num" || m.k === "str") && m.lit === undefined;
}

function isLiteralMember(m: Member): boolean {
  return (m.k === "num" || m.k === "str") && m.lit !== undefined;
}

function compareMembers(a: Member, b: Member): number {
  const d = memberOrder(a) - memberOrder(b);
  if (d !== 0) return d;
  if (a.k === "num" && b.k === "num" && a.lit !== undefined && b.lit !== undefined) return a.lit - b.lit;
  if (a.k === "str" && b.k === "str" && a.lit !== undefined && b.lit !== undefined) {
    return a.lit < b.lit ? -1 : a.lit > b.lit ? 1 : 0;
  }
  if (
    (a.k === "arr" && b.k === "arr") || (a.k === "map" && b.k === "map") || (a.k === "fn" && b.k === "fn")
  ) {
    const x = typeToString([a]);
    const y = typeToString([b]);
    return x < y ? -1 : x > y ? 1 : 0;
  }
  if (a.k === "obj" && b.k === "obj") return a.obj.id - b.obj.id;
  if (a.k === "param" && b.k === "param") return a.param.id - b.param.id;
  return 0;
}

function hasBaseClass(o: ObjType, ms: Member[]): boolean {
  for (const m of ms) {
    if (m.k === "obj" && m.obj !== o && derivesFrom(o, m.obj)) return true;
  }
  return false;
}

export function normalize(ms: Member[]): Type {
  if (hasMember(ms, "unknown")) return UNKNOWN;
  const out: Member[] = [];
  let hasAllNum = false;
  let hasAllStr = false;
  for (const m of ms) {
    if (m.k === "num" && m.lit === undefined) hasAllNum = true;
    if (m.k === "str" && m.lit === undefined) hasAllStr = true;
  }
  for (const m of ms) {
    if (m.k === "num" && m.lit !== undefined && hasAllNum) continue;
    if (m.k === "str" && m.lit !== undefined && hasAllStr) continue;
    if (m.k === "obj" && hasBaseClass(m.obj, ms)) continue;
    let dup = false;
    for (const o of out) {
      if (memberEquals(o, m)) dup = true;
    }
    if (!dup) out.push(m);
  }
  let sorted: Member[] = [];
  for (const m of out) {
    const next: Member[] = [];
    let placed = false;
    for (const o of sorted) {
      if (!placed && compareMembers(o, m) > 0) {
        next.push(m);
        placed = true;
      }
      next.push(o);
    }
    if (!placed) next.push(m);
    sorted = next;
  }
  return sorted;
}

export function union(a: Type, b: Type): Type {
  return normalize(a.concat(b));
}

export function typeEquals(a: Type, b: Type): boolean {
  if (a.length !== b.length) return false;
  let i = 0;
  while (i < a.length) {
    const x = a[i];
    const y = b[i];
    if (x === undefined || y === undefined || !memberEquals(x, y)) return false;
    i += 1;
  }
  return true;
}

export function isNumberType(t: Type): boolean {
  for (const m of t) {
    if (m.k !== "num") return false;
  }
  return true;
}

export function hasMember(t: Type, k: MemberKind): boolean {
  for (const m of t) {
    if (m.k === k) return true;
  }
  return false;
}

export function removeUndefined(t: Type): Type {
  const out: Member[] = [];
  for (const m of t) {
    if (m.k !== "undef") out.push(m);
  }
  return out;
}

export function removeNullish(t: Type): Type {
  const out: Member[] = [];
  for (const m of t) {
    if (m.k !== "undef" && m.k !== "null") out.push(m);
  }
  return out;
}

function memberAssignable(m: Member, t: Type): boolean {
  for (const x of t) {
    if (x.k === "unknown") return true;
    if (m.k === "obj" && x.k === "obj") {
      if (objRelated(m.obj, x.obj, "eq")) return true;
    } else if (m.k === "arr" && x.k === "arr" && x.tuple === undefined && arrayAssignable(m, x.elem)) {
      return true;
    } else if (memberEquals(m, x) || (m.k === x.k && isBaseMember(x))) return true;
  }
  if (m.k === "param" && m.param.constraint !== undefined) return assignable(m.param.constraint, t);
  return false;
}

export function assignable(s: Type, t: Type): boolean {
  for (const m of s) {
    if (!memberAssignable(m, t)) return false;
  }
  return true;
}

export function widen(t: Type): Type {
  const out: Member[] = [];
  for (const m of t) {
    if (m.k === "num") out.push({ k: "num", lit: undefined });
    else if (m.k === "str") out.push({ k: "str", lit: undefined });
    else if (m.k === "bool") {
      out.push({ k: "bool", lit: false });
      out.push({ k: "bool", lit: true });
    } else out.push(m);
  }
  return normalize(out);
}

function membersComparable(a: Member, b: Member): boolean {
  if (a.k === "unknown" || b.k === "unknown") return true;
  if (a.k === "param" || b.k === "param") {
    if (a.k === "param" && b.k === "param") return a.param.id === b.param.id;
    const p = a.k === "param" ? a : b;
    const other = a.k === "param" ? b : a;
    if (p.k !== "param") return false;
    const c = p.param.constraint;
    if (c === undefined) return true;
    for (const m of c) {
      if (membersComparable(m, other)) return true;
    }
    return false;
  }
  if (a.k === "obj" && b.k === "obj") {
    return objRelated(a.obj, b.obj, "covariant") || objRelated(b.obj, a.obj, "covariant");
  }
  return memberEquals(a, b) || (a.k === b.k && (isBaseMember(a) || isBaseMember(b)));
}

export function equalityComparable(a: Type, b: Type): boolean {
  if (a.length === 0 || b.length === 0) return true;
  if (typeEquals(a, UNDEFINED) || typeEquals(b, UNDEFINED)) return true;
  if (typeEquals(a, NULL) || typeEquals(b, NULL)) return true;
  return typesComparable(a, b);
}

function narrowByEquality(t: Type, value: Type, assumeTrue: boolean): Type {
  if (value.length === 0) return t;
  if (assumeTrue) {
    const filtered: Member[] = [];
    for (const m of t) {
      let keep = false;
      for (const v of value) {
        if (membersComparable(m, v)) keep = true;
      }
      if (keep) filtered.push(m);
    }
    let valueHasLiteral = false;
    for (const v of value) {
      if (isLiteralMember(v)) valueHasLiteral = true;
    }
    if (!valueHasLiteral) return normalize(filtered);
    const out: Member[] = [];
    for (const m of filtered) {
      if (isBaseMember(m)) {
        for (const v of value) {
          if (v.k === m.k) out.push(v);
        }
      } else {
        out.push(m);
      }
    }
    return normalize(out);
  }
  const unit = value[0];
  if (value.length !== 1 || unit === undefined || !isUnitMember(unit)) return t;
  const out: Member[] = [];
  for (const m of t) {
    if (memberEquals(m, unit)) continue;
    out.push(m);
  }
  return out;
}

function isTruthyMember(m: Member): boolean | undefined {
  if (m.k === "null" || m.k === "undef") return false;
  if (m.k === "unknown" || m.k === "param") return undefined;
  if (m.k === "bool") return m.lit;
  if (m.k === "str") return m.lit === undefined ? undefined : m.lit.length > 0;
  if (m.k === "sym" || m.k === "arr" || m.k === "map" || m.k === "obj" || m.k === "fn") return true;
  if (m.lit === undefined) return undefined;
  return m.lit !== 0 && m.lit === m.lit;
}

export function narrowByTruthiness(t: Type, assumeTrue: boolean): Type {
  const out: Member[] = [];
  for (const m of t) {
    const truthy = isTruthyMember(m);
    if (truthy === undefined || truthy === assumeTrue) out.push(m);
  }
  return out;
}

function typeofName(m: Member): string {
  if (m.k === "num") return "number";
  if (m.k === "bool") return "boolean";
  if (m.k === "str") return "string";
  if (m.k === "undef") return "undefined";
  if (m.k === "fn") return "function";
  if (m.k === "sym") return "symbol";
  return "object";
}

export function typeofImplied(name: string): Type | undefined {
  if (name === "number") return NUMBER;
  if (name === "boolean") return BOOLEAN;
  if (name === "string") return STRING;
  if (name === "undefined") return UNDEFINED;
  if (name === "symbol") return SYMBOL;
  return undefined;
}

function narrowByTypeof(t: Type, name: string, assumeTrue: boolean): Type {
  const out: Member[] = [];
  for (const m of t) {
    if (m.k === "unknown") {
      const implied = typeofImplied(name);
      if (!assumeTrue) out.push(m);
      else if (implied !== undefined) {
        for (const x of implied) out.push(x);
      }
    } else if ((typeofName(m) === name) === assumeTrue) {
      out.push(m);
    }
  }
  return normalize(out);
}

// As in TypeScript, `x instanceof C` narrows each object member m of the type of x: to m when m is a
// subtype of C, to C when C is a subtype of m, and otherwise m is removed. A member that is not an object
// is removed, and unknown becomes C. When the test fails, the members that are subtypes of C are removed.
function narrowByInstanceof(t: Type, cls: ObjType, assumeTrue: boolean): Type {
  const c: Member = { k: "obj", obj: cls };
  const out: Member[] = [];
  for (const m of t) {
    if (m.k === "unknown") {
      out.push(assumeTrue ? c : m);
    } else if (!assumeTrue) {
      if (!(m.k === "obj" && assignable([m], [c]))) out.push(m);
    } else if (m.k === "obj") {
      if (assignable([m], [c])) out.push(m);
      else if (assignable([c], [m])) out.push(c);
    }
  }
  return normalize(out);
}

// `Array.isArray(x)` is the type guard `arg is any[]`: the true branch keeps the array members, the false
// branch removes them. The checker rejects the members for which tsc forms an intersection.
function narrowByIsArray(t: Type, assumeTrue: boolean): Type {
  const out: Member[] = [];
  for (const m of t) {
    if ((m.k === "arr") === assumeTrue) out.push(m);
  }
  return out;
}

export function canBeTruthy(t: Type): boolean {
  for (const m of t) {
    if (isTruthyMember(m) !== false) return true;
  }
  return false;
}

export function canBeFalsy(t: Type): boolean {
  for (const m of t) {
    if (isTruthyMember(m) !== true) return true;
  }
  return false;
}

export function assignmentReduced(declared: Type, assigned: Type): Type {
  if (assigned.length === 0) return assigned;
  const out: Member[] = [];
  for (const d of declared) {
    let keep = false;
    for (const a of assigned) {
      if (memberAssignable(a, [d])) keep = true;
    }
    if (keep) out.push(d);
  }
  if (!assignable(assigned, out)) return declared;
  return out;
}

function includesMember(t: Type, m: Member): boolean {
  for (const x of t) {
    if (memberEquals(x, m)) return true;
  }
  return false;
}

function coveringAlias(t: Type): TypeAlias | undefined {
  let best: TypeAlias | undefined = undefined;
  for (const m of t) {
    if (m.k !== "obj") continue;
    for (const a of m.obj.aliases) {
      if (best !== undefined && a.type.length <= best.type.length) continue;
      let covered = true;
      for (const x of a.type) {
        if (!includesMember(t, x)) covered = false;
      }
      if (covered) best = a;
    }
  }
  return best;
}

// The number of types that typeToShortString prints before it prints "..." instead. tsc truncates a long type
// string in the same way (defaultMaximumTruncationLength). The name of an instance holds its type arguments,
// and a type argument can double in size at each level of an instantiation.
const SHORT_TYPE_LIMIT = 200;
const shortBudget: number[] = [];

export function typeToShortString(t: Type): string {
  shortBudget.push(SHORT_TYPE_LIMIT);
  const out = typeToString(t);
  shortBudget.pop();
  return out;
}

export function typeToString(t: Type): string {
  const top = shortBudget.length - 1;
  const budget = shortBudget[top];
  if (budget !== undefined) {
    if (budget === 0) return "...";
    shortBudget.pop();
    shortBudget.push(budget - 1);
  }
  if (t.length === 0) return "never";
  if (hasMember(t, "unknown")) return "unknown";
  const aliases: string[] = [];
  let rest = t;
  let alias = coveringAlias(rest);
  while (alias !== undefined) {
    aliases.push(alias.name);
    const left: Type = [];
    for (const m of rest) {
      if (!includesMember(alias.type, m)) left.push(m);
    }
    rest = left;
    alias = coveringAlias(rest);
  }
  return membersToString(rest, aliases);
}

function membersToString(t: Type, aliases: string[]): string {
  const parts: string[] = [];
  let hasFalse = false;
  let hasTrue = false;
  for (const m of t) {
    if (m.k === "bool" && m.lit) hasTrue = true;
    if (m.k === "bool" && !m.lit) hasFalse = true;
  }
  if (hasFalse && hasTrue) parts.push("boolean");
  else if (hasFalse) parts.push("false");
  else if (hasTrue) parts.push("true");
  for (const m of t) {
    if (m.k === "num") parts.push(m.lit === undefined ? "number" : numberToString(m.lit));
  }
  for (const m of t) {
    if (m.k === "str") parts.push(m.lit === undefined ? "string" : quoteString(m.lit));
  }
  if (hasMember(t, "sym")) parts.push("symbol");
  for (const m of t) {
    if (m.k !== "arr") continue;
    const elem = typeToString(m.elem);
    if (m.tuple !== undefined) parts.push((m.readonly ? "readonly [" : "[") + typesToString(m.tuple) + "]");
    else parts.push(elem.includes(" | ") || isFnType(m.elem) ? "(" + elem + ")[]" : elem + "[]");
  }
  for (const m of t) {
    if (m.k === "map" && m.set) parts.push("Set<" + typeToString(m.key) + ">");
    else if (m.k === "map") parts.push("Map<" + typeToString(m.key) + ", " + typeToString(m.value) + ">");
  }
  for (const a of aliases) parts.push(a);
  for (const m of t) {
    if (m.k === "obj") parts.push(objToString(m.obj));
  }
  for (const m of t) {
    if (m.k === "fn") parts.push(t.length + aliases.length > 1 ? "(" + fnToString(m) + ")" : fnToString(m));
  }
  for (const m of t) {
    if (m.k === "param") parts.push(m.param.name);
  }
  if (hasMember(t, "null")) parts.push("null");
  if (hasMember(t, "undef")) parts.push("undefined");
  return parts.join(" | ");
}

function typesToString(ts: Type[]): string {
  const parts: string[] = [];
  for (const t of ts) parts.push(typeToString(t));
  return parts.join(", ");
}

function isFnType(t: Type): boolean {
  const only = t[0];
  return t.length === 1 && only !== undefined && only.k === "fn";
}

function fnToString(m: Member & { k: "fn" }): string {
  return "(" + paramsToString(m) + ") => " + retToString(m);
}

function paramsToString(m: Member & { k: "fn" }): string {
  const params: string[] = [];
  for (let i = 0; i < m.params.length; i++) {
    const p = m.params[i];
    if (p === undefined) break;
    const rest = m.rest && i === m.params.length - 1;
    params.push((rest ? "..." : "") + p.name + (p.optional && !rest ? "?: " : ": ") + typeToString(p.type));
  }
  return params.join(", ");
}

function retToString(m: Member & { k: "fn" }): string {
  const ret = m.ret;
  return ret === undefined ? "void" : typeToString(ret);
}

const printing: ObjType[] = [];

export function objToString(o: ObjType): string {
  if (o.name !== undefined) return o.name;
  for (const x of printing) {
    if (x === o) return "...";
  }
  printing.push(o);
  let out = "{ ";
  for (const p of o.props) {
    const f = p.type[0];
    if (p.method && p.type.length === 1 && f !== undefined && f.k === "fn") {
      out += p.name + "(" + paramsToString(f) + "): " + retToString(f) + "; ";
    } else out += p.name + ": " + typeToString(p.type) + "; ";
  }
  printing.pop();
  return out + "}";
}

function quoteString(v: string): string {
  let out = '"';
  let i = 0;
  while (i < v.length) {
    const c = v.charCodeAt(i);
    if (c === 34) out += '\\"';
    else if (c === 92) out += "\\\\";
    else if (c === 10) out += "\\n";
    else if (c === 9) out += "\\t";
    else if (c === 13) out += "\\r";
    else out += v.slice(i, i + 1);
    i += 1;
  }
  return out + '"';
}
