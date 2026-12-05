// Static types used by the checker.
//
// A type is a normalized union of members. Literal members (e.g. the number 1 or `true`) are kept
// because tsc narrows variables to literal types and reports comparisons between non-overlapping
// types (TS2367). tsac must reject every program tsc rejects, so it tracks the same information.
// `boolean` is represented as the union `false | true`, as in tsc.
// The empty union is `never`.

import { numberToString } from "./sys.ts";

export type Member =
  | { k: "num"; lit: number | undefined } // lit === undefined means all numbers
  | { k: "bool"; lit: boolean };

export type Type = Member[];

export const NUMBER: Type = [{ k: "num", lit: undefined }];
export const BOOLEAN: Type = [{ k: "bool", lit: false }, { k: "bool", lit: true }];

export function numLit(v: number): Type {
  return [{ k: "num", lit: v === 0 ? 0 : v }];
}

export function boolLit(v: boolean): Type {
  return [{ k: "bool", lit: v }];
}

function memberOrder(m: Member): number {
  if (m.k === "bool") return m.lit ? 1 : 0;
  return m.lit === undefined ? 2 : 3;
}

function memberEquals(a: Member, b: Member): boolean {
  if (a.k === "num" && b.k === "num") return a.lit === b.lit;
  if (a.k === "bool" && b.k === "bool") return a.lit === b.lit;
  return false;
}

export function normalize(ms: Member[]): Type {
  const out: Member[] = [];
  let hasAllNum = false;
  for (const m of ms) {
    if (m.k === "num" && m.lit === undefined) hasAllNum = true;
  }
  for (const m of ms) {
    if (m.k === "num" && m.lit !== undefined && hasAllNum) continue;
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

function memberAssignable(m: Member, t: Type): boolean {
  for (const x of t) {
    if (m.k === "num" && x.k === "num" && (x.lit === undefined || x.lit === m.lit)) return true;
    if (m.k === "bool" && x.k === "bool" && x.lit === m.lit) return true;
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
    else {
      out.push({ k: "bool", lit: false });
      out.push({ k: "bool", lit: true });
    }
  }
  return normalize(out);
}

function membersComparable(a: Member, b: Member): boolean {
  if (a.k === "num" && b.k === "num") return a.lit === undefined || b.lit === undefined || a.lit === b.lit;
  if (a.k === "bool" && b.k === "bool") return a.lit === b.lit;
  return false;
}

// Whether tsc accepts `a === b` (TS2367 is reported when the types have no overlap).
export function equalityComparable(a: Type, b: Type): boolean {
  if (a.length === 0 || b.length === 0) return true;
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
  return only.k === "bool" || only.lit !== undefined;
}

// Narrowing of a reference of type `t` by `ref === value` (assumeTrue) or its negation.
// Follows tsc's narrowTypeByEquality for the members tsac supports.
export function narrowByEquality(t: Type, value: Type, assumeTrue: boolean): Type {
  if (assumeTrue) {
    const filtered: Member[] = [];
    for (const m of t) {
      let keep = false;
      for (const v of value) {
        if (membersComparable(m, v)) keep = true;
      }
      if (keep) filtered.push(m);
    }
    // Replace `number` with the literal members of the value (x: number, x === 1 gives x: 1)
    let valueHasAllNum = false;
    const valueNumLits: Member[] = [];
    for (const v of value) {
      if (v.k === "num" && v.lit === undefined) valueHasAllNum = true;
      if (v.k === "num" && v.lit !== undefined) valueNumLits.push(v);
    }
    if (valueHasAllNum || valueNumLits.length === 0) return normalize(filtered);
    const out: Member[] = [];
    for (const m of filtered) {
      if (m.k === "num" && m.lit === undefined) {
        for (const v of valueNumLits) out.push(v);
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
  if (m.k === "bool") return m.lit;
  if (m.lit === undefined) return undefined;
  return m.lit !== 0;
}

// Narrowing of a reference used as a condition.
export function narrowByTruthiness(t: Type, assumeTrue: boolean): Type {
  const out: Member[] = [];
  for (const m of t) {
    const truthy = isTruthyMember(m);
    if (truthy === undefined || truthy === assumeTrue) out.push(m);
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

export function falsyPart(t: Type): Type {
  return narrowByTruthiness(t, false);
}

export function truthyPart(t: Type): Type {
  return narrowByTruthiness(t, true);
}

// Type of a variable right after an assignment (tsc's getAssignmentReducedType):
// members of the declared type that the assigned value may inhabit.
export function assignmentReduced(declared: Type, assigned: Type): Type {
  const out: Member[] = [];
  for (const d of declared) {
    let keep = false;
    for (const a of assigned) {
      if (memberAssignable(a, [d])) keep = true;
    }
    if (keep) out.push(d);
  }
  if (out.length === 0) return assigned;
  return out;
}

export function typeToString(t: Type): string {
  if (t.length === 0) return "never";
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
  return parts.join(" | ");
}
