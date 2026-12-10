// Static types used by the checker.
//
// A type is a normalized union of members. Literal members (e.g. the number 1 or `true`) are kept
// because they select the members of discriminated unions and decide whether a comparison has
// overlapping types (TS2367).
// `boolean` is represented as the union `false | true`, as in tsc. String literal types hold the
// literal's value as a host string (UTF-16 code units).
// The element type of an array type is always a widened type, and array types are related only by
// equality of element types (tsc relates them covariantly; tsac rejects more).
// A Map type has a key type, string or number, and a value type; like array types, Map types are related
// only by equality of their type arguments.
// The empty union is `never`. `unknown` absorbs every other member; `any` is treated as `unknown`.
//
// Object types are structural. An object type is related to another one when it has every property
// of the other one with an identical type (width subtyping with invariant property types). tsc
// relates property types covariantly, which is unsound for mutable properties: writing undefined
// through a `{ x: number | undefined }` reference to a `{ x: number }` object. Identical property
// types also give corresponding properties the same C representation. Interfaces and type aliases
// can be recursive, so the relations assume a pair of object types related while comparing their
// properties.

import { numberToString } from "./sys.ts";

export type Member =
  | { k: "num"; lit: number | undefined } // lit === undefined means all numbers
  | { k: "bool"; lit: boolean }
  | { k: "str"; lit: string | undefined } // lit === undefined means all strings
  | { k: "arr"; elem: Type }
  | { k: "map"; key: Type; value: Type }
  | { k: "obj"; obj: ObjType }
  // A function type; ret undefined means void
  | { k: "fn"; params: FnParam[]; ret: Type | undefined }
  | { k: "null" }
  | { k: "undef" }
  | { k: "unknown" }
  // A type parameter of a generic declaration, whose body is checked for every type it may stand for
  | { k: "param"; param: TypeParamInfo };

type MemberKind =
  | "num"
  | "bool"
  | "str"
  | "arr"
  | "map"
  | "obj"
  | "fn"
  | "null"
  | "undef"
  | "unknown"
  | "param";

// id identifies the declaration of the type parameter. constraint is set after the parameter is created,
// since it may refer to the parameter (`K extends Comparable<K>`); undefined without a constraint.
export interface TypeParamInfo {
  name: string;
  id: number;
  constraint: Type | undefined;
}

export type Type = Member[];

// A parameter of a function type. The name only appears in printed types; function types are related by
// their parameter types.
export interface FnParam {
  name: string;
  type: Type;
}

// method: declared with a method signature (see PropSig)
interface Prop {
  name: string;
  type: Type;
  method: boolean;
}

// A type alias whose type is not a single object type literal, such as `type T = { k: "a" } | { k: "b" }`
export interface TypeAlias {
  name: string;
  type: Type;
}

// props is in declaration order; it is filled after the object type is created so that object types
// can refer to themselves, and ready is set then. name is the interface or type alias name, used in
// diagnostics. An object type without a name lists in aliases the type aliases whose types have it as
// a member, in the order the aliases were resolved; typeToString prints the name of such an alias in
// place of its members. The instance type of a class is nominal: it is assignable only to itself, to
// the instance types of its base classes and to the covariant instance types of a generic class (see
// covariantInstance), while other object types are related by their properties. base is the instance type of the base class; the properties of a derived class start
// with those of its base class.
export interface ObjType {
  id: number;
  name: string | undefined;
  props: Prop[];
  ready: boolean;
  aliases: TypeAlias[];
  nominal: boolean;
  base: ObjType | undefined;
  // For the instance type of a generic class with type arguments other than its own type parameters:
  // the type arguments and the instance type of the generic class; empty and undefined otherwise
  typeArgs: Type[];
  generic: ObjType | undefined;
  // For an instance type of a generic class: whether a value of another instance type of the class has
  // been found assignable to it (see covariantInstance)
  covariantTarget: boolean;
}

// Whether s is t or the instance type of a class derived from t
export function derivesFrom(s: ObjType, t: ObjType): boolean {
  let c: ObjType | undefined = s;
  while (c !== undefined) {
    if (c === t || covariantInstance(c, t)) return true;
    c = c.base;
  }
  return false;
}

// Whether s and t are instance types of the same generic class whose type arguments are equal or are
// instance types of classes, s's derived from t's. Such instances have the same C representation. The
// relation is unsound for writes, which the checker restricts (see narrowableParams).
function covariantInstance(s: ObjType, t: ObjType): boolean {
  if (s.generic === undefined || s.generic !== t.generic) return false;
  for (let i = 0; i < s.typeArgs.length; i++) {
    const a = s.typeArgs[i];
    const b = t.typeArgs[i];
    if (a === undefined || b === undefined) return false;
    if (typeEquals(a, b)) continue;
    const x = classInstanceOf(a);
    const y = classInstanceOf(b);
    if (x === undefined || y === undefined || !derivesFrom(x, y)) return false;
  }
  t.covariantTarget = true;
  return true;
}

// Whether a value of instance type o of a generic class may be an instance for other type arguments
export function hasCovariantInstances(o: ObjType): boolean {
  if (o.generic === undefined) return false;
  for (const a of o.typeArgs) {
    if (classInstanceOf(a) !== undefined) return true;
  }
  return false;
}

// The instance type of a class when t is that type alone
export function classInstanceOf(t: Type): ObjType | undefined {
  const m = t[0];
  return t.length === 1 && m !== undefined && m.k === "obj" && m.obj.nominal ? m.obj : undefined;
}

export function findProp(o: ObjType, name: string): Prop | undefined {
  for (const p of o.props) {
    if (p.name === name) return p;
  }
  return undefined;
}

// Pairs of object types assumed to be related while their properties are compared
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

// Whether every property of t is a property of s whose type is related by rel:
// "eq" (identical types, used by tsac's assignability), "covariant" (assignable, tsc's rule) or
// "same" (both directions of "eq": structurally identical object types). A class instance type is
// related by "eq" and "covariant" to the instance types of its base classes, and by "same" only to
// itself.
function objRelated(s: ObjType, t: ObjType, rel: string): boolean {
  if (s === t || assumed(s, t, rel)) return true;
  if (s.nominal || t.nominal) return rel !== "same" && derivesFrom(s, t);
  // Types are only compared by identity until their properties are known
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

// tsc's assignability for the members tsac supports (property types are related covariantly). It is
// used where tsc's judgment is needed: to explain why tsac rejects an assignment tsc accepts, and to
// decide whether tsc reports a comparison of object types.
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

// Narrowing performed by a condition, as a function of the condition's outcome. It is recorded for
// the initializer of a `const` without a type annotation: where such a constant is used as a
// condition, tsc applies the narrowing of the initializer again (aliased conditions). Operand types
// are those at the declaration. Only constant references are recorded, because tsc inlines the
// narrowing only for them. `alias` marks the inlining of another constant; tsc inlines at most five
// levels.
export type Narrowing =
  | { k: "none" }
  // The reference with this key and declared type is narrowed by `how` when the condition holds
  | { k: "ref"; key: string; declared: Type; how: Narrow }
  | { k: "not"; n: Narrowing }
  | { k: "and"; l: Narrowing; r: Narrowing }
  | { k: "or"; l: Narrowing; r: Narrowing }
  | { k: "both"; a: Narrowing; b: Narrowing }
  | { k: "alias"; n: Narrowing };

// How one reference is narrowed (tsc's narrowType for one reference and one outcome):
// "eq": `ref === value` (isEq) or `ref !== value`; "typeof": `typeof ref === name` or its negation;
// "truthy": the reference is truthy or falsy; "clause": the reference is the discriminant of a switch
// and control enters the clauses start..end-1 from the switch (see narrowBySwitch); "disc": the
// reference is an object whose property `prop`, a discriminant, is narrowed by `how`.
export type Narrow =
  | { k: "eq"; value: Type; isEq: boolean }
  | { k: "typeof"; name: string; isEq: boolean }
  | { k: "truthy"; truthy: boolean }
  | { k: "clause"; types: Type[]; start: number; end: number }
  | { k: "disc"; prop: string; how: Narrow };

// The narrowing for the other outcome of the same condition. A switch clause has no other outcome; its
// narrowing is never negated.
export function negateNarrow(n: Narrow): Narrow {
  switch (n.k) {
    case "eq":
      return { k: "eq", value: n.value, isEq: !n.isEq };
    case "typeof":
      return { k: "typeof", name: n.name, isEq: !n.isEq };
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
    case "truthy":
      return narrowByTruthiness(t, n.truthy);
    case "clause":
      return narrowBySwitch(t, n.types, n.start, n.end);
    case "disc":
      return narrowByDiscriminant(t, n.prop, n.how);
  }
}

// The union of the types of property `name` in every member of t (tsc's getTypeOfPropertyOfType on a
// union); undefined when a member is not an object type or lacks the property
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

// tsc's isLiteralType: boolean, a unit type, or a union of unit types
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

// tsc's isDiscriminantProperty for the declared type t of a reference: t is a union, and among its
// object members that have the property (members without it make the property partial, which tsc
// allows here), the property types are not all identical and at least one is a literal type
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

// tsc's narrowTypeByDiscriminant: the property type of the whole union is narrowed, and the members
// whose own property type is comparable to the result are kept. When some member lacks the property,
// tsc finds no property type and does not narrow.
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

// tsc's areTypesComparable for the members tsac supports
export function typesComparable(a: Type, b: Type): boolean {
  for (const x of a) {
    for (const y of b) {
      if (membersComparable(x, y)) return true;
    }
  }
  return false;
}

// tsc's narrowTypeBySwitchOnDiscriminant. `types` are the types of the case expressions in clause
// order, with never for the default clause; control enters the clauses start..end-1 directly from the
// switch (start === end: no case matches and there is no default clause).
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
  // Unit members that are the type of some case expression are removed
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

// tsc's isExhaustiveSwitchStatement: the discriminant has a literal type, every case expression has a
// unit type, and every member of the discriminant's type is the type of a case expression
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
  return [{ k: "arr", elem: elem }];
}

export function arrayElem(t: Type): Type | undefined {
  const only = t[0];
  if (t.length !== 1 || only === undefined || only.k !== "arr") return undefined;
  return only.elem;
}

export function mapOf(key: Type, value: Type): Type {
  return [{ k: "map", key: key, value: value }];
}

export interface MapArgs {
  key: Type;
  value: Type;
}

// The type arguments of the only Map member of t; undefined if t has no or several Map members
export function onlyMap(t: Type): MapArgs | undefined {
  let found: MapArgs | undefined = undefined;
  for (const m of t) {
    if (m.k !== "map") continue;
    if (found !== undefined) return undefined;
    found = { key: m.key, value: m.value };
  }
  return found;
}

function memberOrder(m: Member): number {
  if (m.k === "bool") return m.lit ? 1 : 0;
  if (m.k === "num") return m.lit === undefined ? 2 : 3;
  if (m.k === "str") return m.lit === undefined ? 4 : 5;
  if (m.k === "arr") return 6;
  if (m.k === "map") return 7;
  if (m.k === "obj") return 8;
  if (m.k === "fn") return 9;
  if (m.k === "null") return 10;
  if (m.k === "undef") return 11;
  if (m.k === "param") return 12;
  return 13;
}

function memberEquals(a: Member, b: Member): boolean {
  if (a.k === "num" && b.k === "num") return a.lit === b.lit;
  if (a.k === "bool" && b.k === "bool") return a.lit === b.lit;
  if (a.k === "str" && b.k === "str") return a.lit === b.lit;
  if (a.k === "arr" && b.k === "arr") return typeEquals(a.elem, b.elem);
  if (a.k === "map" && b.k === "map") return typeEquals(a.key, b.key) && typeEquals(a.value, b.value);
  if (a.k === "obj" && b.k === "obj") return objRelated(a.obj, b.obj, "same");
  if (a.k === "fn" && b.k === "fn") return fnEquals(a, b);
  if (a.k === "param" && b.k === "param") return a.param.id === b.param.id;
  return a.k === b.k && (a.k === "null" || a.k === "undef" || a.k === "unknown");
}

// Function types are related only by identity of their parameter and return types. tsc relates
// parameter types contravariantly, but parameters of different representations would need a
// converting function.
function fnEquals(a: Member & { k: "fn" }, b: Member & { k: "fn" }): boolean {
  if (a.params.length !== b.params.length) return false;
  for (let i = 0; i < a.params.length; i++) {
    const p = a.params[i];
    const q = b.params[i];
    if (p === undefined || q === undefined || !typeEquals(p.type, q.type)) return false;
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

// Whether ms has the instance type of a base class of the class whose instance type is o
function hasBaseClass(o: ObjType, ms: Member[]): boolean {
  for (const m of ms) {
    if (m.k === "obj" && m.obj !== o && derivesFrom(o, m.obj)) return true;
  }
  return false;
}

export function normalize(ms: Member[]): Type {
  for (const m of ms) {
    if (m.k === "unknown") return UNKNOWN;
  }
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
    // The instances of a derived class are instances of its base class (tsc's subtype reduction)
    if (m.k === "obj" && hasBaseClass(m.obj, ms)) continue;
    let dup = false;
    for (const o of out) {
      if (memberEquals(o, m)) dup = true;
    }
    if (!dup) out.push(m);
  }
  // Insertion sort without index assignment; stable like Array.prototype.sort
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

// tsc's getNonNullableType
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
    if (m.k === "num" && x.k === "num" && (x.lit === undefined || x.lit === m.lit)) return true;
    if (m.k === "bool" && x.k === "bool" && x.lit === m.lit) return true;
    if (m.k === "str" && x.k === "str" && (x.lit === undefined || x.lit === m.lit)) return true;
    if (m.k === "arr" && x.k === "arr" && typeEquals(m.elem, x.elem)) return true;
    if (m.k === "map" && x.k === "map" && memberEquals(m, x)) return true;
    if (m.k === "obj" && x.k === "obj" && objRelated(m.obj, x.obj, "eq")) return true;
    if (m.k === "fn" && x.k === "fn" && fnEquals(m, x)) return true;
    if (m.k === "null" && x.k === "null") return true;
    if (m.k === "undef" && x.k === "undef") return true;
    if (m.k === "param" && x.k === "param" && m.param.id === x.param.id) return true;
  }
  // A type parameter stands for a type assignable to its constraint
  if (m.k === "param" && m.param.constraint !== undefined) return assignable(m.param.constraint, t);
  return false;
}

export function assignable(s: Type, t: Type): boolean {
  for (const m of s) {
    if (!memberAssignable(m, t)) return false;
  }
  return true;
}

// Replaces literal members with their base types (`let x = 1` declares `x: number`).
export function widen(t: Type): Type {
  const out: Member[] = [];
  for (const m of t) {
    if (m.k === "num") out.push({ k: "num", lit: undefined });
    else if (m.k === "str") out.push({ k: "str", lit: undefined });
    else if (
      m.k === "arr" || m.k === "map" || m.k === "obj" || m.k === "fn" || m.k === "null" || m.k === "undef" ||
      m.k === "unknown" || m.k === "param"
    ) {
      out.push(m);
    } else {
      out.push({ k: "bool", lit: false });
      out.push({ k: "bool", lit: true });
    }
  }
  return normalize(out);
}

// As in tsc, a type parameter is comparable to itself, and through its constraint to other types; an
// unconstrained one to every type except other type parameters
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
  if (a.k === "num" && b.k === "num") return a.lit === undefined || b.lit === undefined || a.lit === b.lit;
  if (a.k === "bool" && b.k === "bool") return a.lit === b.lit;
  if (a.k === "str" && b.k === "str") return a.lit === undefined || b.lit === undefined || a.lit === b.lit;
  if (a.k === "arr" && b.k === "arr") return typeEquals(a.elem, b.elem);
  if (a.k === "map" && b.k === "map") return memberEquals(a, b);
  // tsc reports a comparison of object types unless one is comparable to the other; being assignable
  // implies being comparable
  if (a.k === "obj" && b.k === "obj") {
    return objRelated(a.obj, b.obj, "covariant") || objRelated(b.obj, a.obj, "covariant");
  }
  if (a.k === "fn" && b.k === "fn") return fnEquals(a, b);
  return a.k === b.k && (a.k === "null" || a.k === "undef");
}

// Whether tsc accepts `a === b` (TS2367 is reported when the types have no overlap).
// Any type can be compared with `undefined` or `null` itself.
export function equalityComparable(a: Type, b: Type): boolean {
  if (a.length === 0 || b.length === 0) return true;
  if (typeEquals(a, UNDEFINED) || typeEquals(b, UNDEFINED)) return true;
  if (typeEquals(a, NULL) || typeEquals(b, NULL)) return true;
  return typesComparable(a, b);
}

function isUnit(t: Type): boolean {
  const only = t[0];
  return t.length === 1 && only !== undefined && isUnitMember(only);
}

// Narrowing of a reference of type `t` by `ref === value` (assumeTrue) or its negation.
// Follows tsc's narrowTypeByEquality for the members tsac supports.
function narrowByEquality(t: Type, value: Type, assumeTrue: boolean): Type {
  // Every type is comparable to never (areTypesComparable), so nothing is filtered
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
    // tsc's replacePrimitivesWithLiterals: when the value has a literal member, `number` and `string`
    // are replaced by the value's members of the same kind (x: number, x === 1 gives x: 1)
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
  if (!isUnit(value)) return t;
  const unit = value[0];
  const out: Member[] = [];
  for (const m of t) {
    if (unit !== undefined && memberEquals(m, unit)) continue;
    out.push(m);
  }
  return out;
}

function isTruthyMember(m: Member): boolean | undefined {
  if (m.k === "null" || m.k === "undef") return false;
  if (m.k === "unknown" || m.k === "param") return undefined;
  if (m.k === "bool") return m.lit;
  if (m.k === "str") return m.lit === undefined ? undefined : m.lit.length > 0;
  if (m.k === "arr" || m.k === "map" || m.k === "obj" || m.k === "fn") return true;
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

// Result of `typeof` for a value of the member (arrays and maps are objects)
function typeofName(m: Member): string {
  if (m.k === "num") return "number";
  if (m.k === "bool") return "boolean";
  if (m.k === "str") return "string";
  if (m.k === "undef") return "undefined";
  if (m.k === "fn") return "function";
  return "object";
}

// The type that `typeof x === name` implies for x: unknown, when name is the name of a primitive type
// tsac represents. undefined for other names.
export function typeofImplied(name: string): Type | undefined {
  if (name === "number") return NUMBER;
  if (name === "boolean") return BOOLEAN;
  if (name === "string") return STRING;
  if (name === "undefined") return UNDEFINED;
  return undefined;
}

// Narrowing of a reference of type `t` by `typeof ref === name` (assumeTrue) or its negation
// (tsc's narrowTypeByTypeof). unknown is replaced by the implied type in the true branch and kept
// in the false branch; the caller rejects names without an implied type when t contains unknown.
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

export function falsyPart(t: Type): Type {
  return narrowByTruthiness(t, false);
}

export function truthyPart(t: Type): Type {
  return narrowByTruthiness(t, true);
}

// Type of a variable right after an assignment (tsc's getAssignmentReducedType):
// members of the declared type that the assigned value may inhabit.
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

// The alias with the most members among the aliases whose members are all in t; the first one resolved
// among those with the same number of members. For `type A = B`, B is resolved first, and tsc prints B.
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

// tsc prints a type declared with an alias by the alias name. tsac does not record where a type comes
// from, so it prints an alias name for the members of t that make up the whole type of the alias. This
// also stops the printing of a recursive alias such as `type T = { next: T[] } | { k: "b" }`: printing
// the property next prints T again, which is the alias name.
export function typeToString(t: Type): string {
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

// The members of t joined with " | "; the alias names are placed before the object members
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
  for (const m of t) {
    if (m.k !== "arr") continue;
    const elem = typeToString(m.elem);
    parts.push(elem.includes(" | ") || isFnType(m.elem) ? "(" + elem + ")[]" : elem + "[]");
  }
  for (const m of t) {
    if (m.k === "map") parts.push("Map<" + typeToString(m.key) + ", " + typeToString(m.value) + ">");
  }
  for (const a of aliases) parts.push(a);
  for (const m of t) {
    if (m.k === "obj") parts.push(objToString(m.obj));
  }
  // tsc writes a function type in a union with parentheses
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

function isFnType(t: Type): boolean {
  const only = t[0];
  return t.length === 1 && only !== undefined && only.k === "fn";
}

// A function type as tsc prints it: `(x: number, y: string) => void`
function fnToString(m: Member & { k: "fn" }): string {
  return "(" + paramsToString(m) + ") => " + retToString(m);
}

function paramsToString(m: Member & { k: "fn" }): string {
  const params: string[] = [];
  for (const p of m.params) params.push(p.name + ": " + typeToString(p.type));
  return params.join(", ");
}

function retToString(m: Member & { k: "fn" }): string {
  const ret = m.ret;
  return ret === undefined ? "void" : typeToString(ret);
}

// The anonymous object types whose properties are being printed. A property can refer to part of the
// members of an alias, as in `type T = { k: "a"; next: T & { k: "a" } } | { k: "b" }`, and then the
// alias name is not printed for them; the printing reaches the object type again, which is printed as
// "...", as tsc does.
const printing: ObjType[] = [];

// An interface or alias by its name; an anonymous object type as tsc prints it: `{ x: number; }`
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

// Formats a string literal type as tsc prints it in diagnostics.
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
