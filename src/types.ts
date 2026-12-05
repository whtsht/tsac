// Static types used by the checker.
//
// A type is a normalized union of members. Literal members (e.g. the number 1 or `true`) are kept
// because tsc narrows variables to literal types and reports comparisons between non-overlapping
// types (TS2367). tsac must reject every program tsc rejects, so it tracks the same information.
// `boolean` is represented as the union `false | true`, as in tsc. String literal types hold the
// literal's value as a host string (UTF-16 code units).
// The element type of an array type is always a widened type, and array types are related only by
// equality of element types (tsc relates them covariantly; tsac rejects more).
// The empty union is `never`. `unknown` absorbs every other member; `any` is treated as `unknown`.

import { numberToString } from "./sys.ts";

export type Member =
  | { k: "num"; lit: number | undefined } // lit === undefined means all numbers
  | { k: "bool"; lit: boolean }
  | { k: "str"; lit: string | undefined } // lit === undefined means all strings
  | { k: "arr"; elem: Type }
  | { k: "undef" }
  | { k: "unknown" };

export type Type = Member[];

// Narrowing performed by a condition, as a function of the condition's outcome. It is recorded for
// the initializer of a `const` without a type annotation: where such a constant is used as a
// condition, tsc applies the narrowing of the initializer again (aliased conditions). Operand types
// are those at the declaration. Only constant references are recorded, because tsc inlines the
// narrowing only for them. `alias` marks the inlining of another constant; tsc inlines at most five
// levels.
export type Narrowing =
  | { k: "none" }
  | { k: "eq"; key: string; declared: Type; value: Type; isEq: boolean }
  | { k: "truthy"; key: string; declared: Type }
  | { k: "not"; n: Narrowing }
  | { k: "and"; l: Narrowing; r: Narrowing }
  | { k: "or"; l: Narrowing; r: Narrowing }
  | { k: "both"; a: Narrowing; b: Narrowing }
  | { k: "typeof"; key: string; declared: Type; name: string; isEq: boolean }
  | { k: "alias"; n: Narrowing };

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
export const UNKNOWN: Type = [{ k: "unknown" }];

// Type of a `typeof` expression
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

function memberOrder(m: Member): number {
  if (m.k === "bool") return m.lit ? 1 : 0;
  if (m.k === "num") return m.lit === undefined ? 2 : 3;
  if (m.k === "str") return m.lit === undefined ? 4 : 5;
  if (m.k === "arr") return 6;
  if (m.k === "undef") return 7;
  return 8;
}

function memberEquals(a: Member, b: Member): boolean {
  if (a.k === "num" && b.k === "num") return a.lit === b.lit;
  if (a.k === "bool" && b.k === "bool") return a.lit === b.lit;
  if (a.k === "str" && b.k === "str") return a.lit === b.lit;
  if (a.k === "arr" && b.k === "arr") return typeEquals(a.elem, b.elem);
  return a.k === b.k && (a.k === "undef" || a.k === "unknown");
}

function isBaseMember(m: Member): boolean {
  return (m.k === "num" || m.k === "str") && m.lit === undefined;
}

function isLiteralMember(m: Member): boolean {
  return (m.k === "num" || m.k === "str") && m.lit !== undefined;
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
    let dup = false;
    for (const o of out) {
      if (memberEquals(o, m)) dup = true;
    }
    if (!dup) out.push(m);
  }
  out.sort((a, b) => {
    const d = memberOrder(a) - memberOrder(b);
    if (d !== 0) return d;
    if (a.k === "num" && b.k === "num" && a.lit !== undefined && b.lit !== undefined) return a.lit - b.lit;
    if (a.k === "str" && b.k === "str" && a.lit !== undefined && b.lit !== undefined) {
      return a.lit < b.lit ? -1 : a.lit > b.lit ? 1 : 0;
    }
    if (a.k === "arr" && b.k === "arr") {
      const x = typeToString(a.elem);
      const y = typeToString(b.elem);
      return x < y ? -1 : x > y ? 1 : 0;
    }
    return 0;
  });
  return out;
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

export function isBooleanType(t: Type): boolean {
  for (const m of t) {
    if (m.k !== "bool") return false;
  }
  return true;
}

export function isStringType(t: Type): boolean {
  for (const m of t) {
    if (m.k !== "str") return false;
  }
  return true;
}

export function hasMember(t: Type, k: Member["k"]): boolean {
  for (const m of t) {
    if (m.k === k) return true;
  }
  return false;
}

// tsc's getNonNullableType
export function removeUndefined(t: Type): Type {
  const out: Member[] = [];
  for (const m of t) {
    if (m.k !== "undef") out.push(m);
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
    if (m.k === "undef" && x.k === "undef") return true;
  }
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
    else if (m.k === "arr" || m.k === "undef" || m.k === "unknown") out.push(m);
    else {
      out.push({ k: "bool", lit: false });
      out.push({ k: "bool", lit: true });
    }
  }
  return normalize(out);
}

function membersComparable(a: Member, b: Member): boolean {
  if (a.k === "unknown" || b.k === "unknown") return true;
  if (a.k === "num" && b.k === "num") return a.lit === undefined || b.lit === undefined || a.lit === b.lit;
  if (a.k === "bool" && b.k === "bool") return a.lit === b.lit;
  if (a.k === "str" && b.k === "str") return a.lit === undefined || b.lit === undefined || a.lit === b.lit;
  if (a.k === "arr" && b.k === "arr") return typeEquals(a.elem, b.elem);
  return a.k === "undef" && b.k === "undef";
}

// Whether tsc accepts `a === b` (TS2367 is reported when the types have no overlap).
// Any type can be compared with `undefined` itself.
export function equalityComparable(a: Type, b: Type): boolean {
  if (a.length === 0 || b.length === 0) return true;
  if (typeEquals(a, UNDEFINED) || typeEquals(b, UNDEFINED)) return true;
  for (const x of a) {
    for (const y of b) {
      if (membersComparable(x, y)) return true;
    }
  }
  return false;
}

function isUnit(t: Type): boolean {
  const only = t[0];
  if (t.length !== 1 || only === undefined) return false;
  return only.k === "bool" || only.k === "undef" || isLiteralMember(only);
}

// Narrowing of a reference of type `t` by `ref === value` (assumeTrue) or its negation.
// Follows tsc's narrowTypeByEquality for the members tsac supports.
export function narrowByEquality(t: Type, value: Type, assumeTrue: boolean): Type {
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
  if (m.k === "undef") return false;
  if (m.k === "unknown") return undefined;
  if (m.k === "bool") return m.lit;
  if (m.k === "str") return m.lit === undefined ? undefined : m.lit.length > 0;
  if (m.k === "arr") return true;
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

// Result of `typeof` for a value of the member (arrays are objects)
export function typeofName(m: Member): string {
  if (m.k === "num") return "number";
  if (m.k === "bool") return "boolean";
  if (m.k === "str") return "string";
  if (m.k === "undef") return "undefined";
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
export function narrowByTypeof(t: Type, name: string, assumeTrue: boolean): Type {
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

export function typeToString(t: Type): string {
  if (t.length === 0) return "never";
  if (hasMember(t, "unknown")) return "unknown";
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
    parts.push(elem.includes(" | ") ? "(" + elem + ")[]" : elem + "[]");
  }
  if (hasMember(t, "undef")) parts.push("undefined");
  return parts.join(" | ");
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
