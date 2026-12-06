// Environments and references: narrowed types of references, the sound narrowings that describe the
// values (see Env.sound), and the check that a narrowed type read from an environment contains the
// value.

import { Expr } from "../ast.ts";
import { numberToString } from "../sys.ts";
import { repOfType, VarSym } from "../tir.ts";
import {
  applyNarrow,
  assignable,
  isDiscriminantProperty,
  Member,
  Narrow,
  Narrowing,
  negateNarrow,
  normalize,
  NUMBER,
  propertyType,
  removeUndefined,
  soundNarrow,
  Type,
  typeEquals,
  typeToString,
  UNDEFINED,
  union,
} from "../types.ts";
import { ALIAS_LEVELS, Cx, Env, NO_NARROWING, report } from "./context.ts";
import { isConstantName, lookup } from "./names.ts";

export function newEnv(): Env {
  return { dead: false, vars: new Map(), sound: new Map() };
}

export function deadEnv(): Env {
  return { dead: true, vars: new Map(), sound: new Map() };
}

export function cloneEnv(e: Env): Env {
  return { dead: e.dead, vars: new Map(e.vars), sound: new Map(e.sound) };
}

function joinMaps(maps: Map<string, Type>[]): Map<string, Type> {
  const out = new Map<string, Type>();
  const first = maps[0];
  if (first === undefined) return out;
  for (const [id, t] of first) {
    let acc = t;
    let inAll = true;
    for (const other of maps) {
      const o = other.get(id);
      if (o === undefined) inAll = false;
      else acc = union(acc, o);
    }
    if (inAll) out.set(id, acc);
  }
  return out;
}

export function joinEnvs(envs: Env[]): Env {
  const vars: Map<string, Type>[] = [];
  const sound: Map<string, Type>[] = [];
  for (const e of envs) {
    if (e.dead) continue;
    vars.push(e.vars);
    sound.push(e.sound);
  }
  if (vars.length === 0) return deadEnv();
  return { dead: false, vars: joinMaps(vars), sound: joinMaps(sound) };
}

// Replaces the state of env with that of other
export function assignEnv(env: Env, other: Env): void {
  env.dead = other.dead || env.dead;
  env.vars = other.vars;
  env.sound = other.sound;
}

function mapEquals(a: Map<string, Type>, b: Map<string, Type>): boolean {
  if (a.size !== b.size) return false;
  for (const [id, t] of a) {
    const o = b.get(id);
    if (o === undefined || !typeEquals(t, o)) return false;
  }
  return true;
}

export function envEquals(a: Env, b: Env): boolean {
  return a.dead === b.dead && mapEquals(a.vars, b.vars) && mapEquals(a.sound, b.sound);
}

function varKey(sym: VarSym): string {
  return "" + sym.id;
}

function typeOfKey(env: Env, key: string, declared: Type): Type {
  if (env.dead) return declared;
  const t = env.vars.get(key);
  if (t !== undefined) return t;
  return declared;
}

function typeOfVar(env: Env, sym: VarSym): Type {
  return typeOfKey(env, varKey(sym), sym.declared);
}

// tsc's narrowed type of a variable when it contains the variable's value (see soundNarrow); otherwise
// reports and returns undefined
export function trustedVarType(cx: Cx, env: Env, sym: VarSym, pos: number): Type | undefined {
  const ty = typeOfVar(env, sym);
  if (describes(ty, soundType(env, { key: varKey(sym), declared: sym.declared }))) {
    return ty;
  }
  report(cx, pos, untrustedNarrowing("a variable", ty, UNTRUSTED_VALUE));
  return undefined;
}

const UNTRUSTED_VALUE = "tsc narrowed it by comparing it with a value whose type need not contain the " +
  "value";

// The part of a reference that identifies its narrowings (see Ref)
interface RefKey {
  key: string;
  declared: Type;
}

// The members of a that are assignable to b and the members of b that are assignable to a. The
// declared type of a property reference depends on the narrowed type of its object, so it can be
// narrower than the declared type a narrowing was computed from; tsc computes the narrowing from the
// current declared type.
function intersect(a: Type, b: Type): Type {
  const out: Member[] = [];
  for (const m of a) {
    if (assignable([m], b)) out.push(m);
  }
  for (const m of b) {
    if (assignable([m], a)) out.push(m);
  }
  return normalize(out);
}

// tsc's narrowed type of a reference
export function refType(env: Env, ref: RefKey): Type {
  if (env.dead) return ref.declared;
  const t = env.vars.get(ref.key);
  return t === undefined ? ref.declared : intersect(t, ref.declared);
}

// The type of a reference that describes its value (see Env.sound)
export function soundType(env: Env, ref: RefKey): Type {
  if (env.dead) return ref.declared;
  const t = env.sound.get(ref.key);
  return t === undefined ? ref.declared : intersect(t, ref.declared);
}

function deleteBelow(map: Map<string, Type>, key: string): void {
  for (const k of map.keys()) {
    if (k.startsWith(key + ".") || k.startsWith(key + "[")) map.delete(k);
  }
}

// Records the type of a reference after an assignment or declaration. A new value also discards the
// narrowing of the references below it: properties `x.p` (including `length`) and elements `x[...]`
// (tsc: containsMatchingReference).
export function setKey(env: Env, key: string, t: Type): void {
  if (env.dead) return;
  env.vars.set(key, t);
  deleteBelow(env.vars, key);
  env.sound.set(key, t);
  deleteBelow(env.sound, key);
}

export function setVar(env: Env, sym: VarSym, t: Type): void {
  setKey(env, varKey(sym), t);
}

// Narrows a reference: its type in vars is narrowed by `how`, and so is its sound type when `sound` is
// true. When `sound` is false the sound type is kept, as the narrowing need not describe the value.
function narrowKey(env: Env, ref: RefKey, how: Narrow, sound: boolean): void {
  if (env.dead) return;
  const cur = soundType(env, ref);
  env.vars.set(ref.key, applyNarrow(refType(env, ref), how));
  if (sound) env.sound.set(ref.key, applyNarrow(cur, soundNarrow(how)));
}

// Narrows a reference and, when it is a discriminant property `b.p`, also its object b (tsc's
// getDiscriminantPropertyAccess). `settled`: no call, no write to a property and no pop has been checked
// since the reference was read, so the narrowing describes the values of property and element
// references.
export function narrowIn(env: Env, ref: Ref, how: Narrow, settled: boolean): void {
  narrowKey(env, ref, how, settled || !isChangedByCalls(ref.key));
  const base = discriminantBase(ref);
  if (base !== undefined && ref.prop !== undefined) {
    narrowKey(env, base, { k: "disc", prop: ref.prop, how: how }, settled || !isChangedByCalls(base.key));
  }
}

// The object of a property reference whose property is a discriminant of the object's declared type.
// Narrowing the object keeps the members whose property can hold the compared value; each object
// keeps the property types of the member it was created as, so this narrowing describes the object
// even after its property changes.
function discriminantBase(ref: Ref): Ref | undefined {
  if (ref.base === undefined || ref.prop === undefined) return undefined;
  return isDiscriminantProperty(ref.base.declared, ref.prop) ? ref.base : undefined;
}

// The narrowing tsc applies again where a constant aliasing the condition is used: that of the
// constant references among the reference and its discriminated object
export function refNarrowing(ref: Ref, how: Narrow): Narrowing {
  let n: Narrowing = ref.constant
    ? { k: "ref", key: ref.key, declared: ref.declared, how: how }
    : NO_NARROWING;
  const base = discriminantBase(ref);
  if (base !== undefined && base.constant && ref.prop !== undefined) {
    const disc: Narrow = { k: "disc", prop: ref.prop, how: how };
    n = bothNarrowing(n, { k: "ref", key: base.key, declared: base.declared, how: disc });
  }
  return n;
}

// The references that a call can change: those that contain a property access or an element access.
// Only variables are not changed by calls; a call can write any property and can remove elements with
// pop.
function isChangedByCalls(key: string): boolean {
  return key.includes(".") || key.includes("[");
}

// A call to a user-defined function can write any property of any object and remove elements of any
// array
export function invalidateAll(cx: Cx, env: Env): void {
  cx.invalidations += 1;
  for (const k of env.sound.keys()) {
    if (isChangedByCalls(k)) env.sound.delete(k);
  }
}

// pop removes the last element of some array: every element reference may name that element
export function invalidateElements(cx: Cx, env: Env): void {
  cx.invalidations += 1;
  for (const k of env.sound.keys()) {
    if (k.includes("[")) env.sound.delete(k);
  }
}

// A write to the property `name` of some object: every reference through a property of that name may
// reach the same object. Keys join property names with "." and element names with "["; property names
// are identifiers, so the name ends where the next access starts.
export function invalidateProperty(cx: Cx, env: Env, name: string): void {
  cx.invalidations += 1;
  const part = "." + name;
  for (const k of env.sound.keys()) {
    let at = k.indexOf(part);
    while (at >= 0) {
      const next = k.charAt(at + part.length);
      if (next === "" || next === "." || next === "[") {
        env.sound.delete(k);
        break;
      }
      at = k.indexOf(part, at + 1);
    }
  }
}

// The expression whose reference a condition narrows: tsc looks through parentheses and through
// assignments (`(x = f()) === 1` narrows x).
function refTarget(e: Expr): Expr {
  let cur = e;
  while (cur.kind === "Paren" || (cur.kind === "Assign" && cur.op === "=")) {
    cur = cur.kind === "Paren" ? cur.expr : cur.target;
  }
  return cur;
}

function refSym(cx: Cx, e: Expr): VarSym | undefined {
  const u = refTarget(e);
  if (u.kind !== "Ident") return undefined;
  const b = lookup(cx, u.name);
  if (b === undefined || b.k !== "var" || !b.sym.ready) return undefined;
  return b.sym;
}

// A reference that tsc narrows: a variable, a property `x.p` (including `length`), or an element
// (see elementRef).
// `constant` tells whether tsc applies aliased conditions to it (isConstantReference).
// For a property reference `b.p`, base is the reference b and prop is p. Its declared type is the
// type of p in tsc's narrowed type of b. A property is read only after its object is read, and that
// read is accepted only when tsc's type of the object contains its sound type (describes).
export interface Ref {
  key: string;
  sym: VarSym;
  declared: Type;
  constant: boolean;
  base: Ref | undefined;
  prop: string | undefined;
}

export function narrowRef(cx: Cx, e: Expr, env: Env): Ref | undefined {
  const u = refTarget(e);
  if (u.kind === "Member") return memberRef(cx, u, env);
  if (u.kind === "Index") return elementRef(cx, u, env);
  const sym = refSym(cx, u);
  if (sym === undefined) return undefined;
  return {
    key: varKey(sym),
    sym: sym,
    declared: sym.declared,
    constant: u.kind === "Ident" && isConstantName(cx, u.name, sym),
    base: undefined,
    prop: undefined,
  };
}

// tsc (isMatchingReference): `o.p` is a reference when o is a variable, an element reference or a
// property reference. tsc's isConstantReference requires a readonly property of a constant reference:
// the `length` of a string and the `size` of a Map are readonly, Array's `length` and the properties of
// interfaces (tsac has no readonly properties) are not.
function memberRef(cx: Cx, e: Expr & { kind: "Member" }, env: Env): Ref | undefined {
  const base = narrowRef(cx, e.object, env);
  if (base === undefined) return undefined;
  const t = removeUndefined(refType(env, base));
  const rep = repOfType(t);
  if (e.name === "length" && (rep === "str" || rep === "arr")) {
    return {
      key: base.key + ".length",
      sym: base.sym,
      declared: NUMBER,
      constant: rep === "str" && base.constant,
      base: base,
      prop: undefined,
    };
  }
  if (e.name === "size" && rep === "map") {
    return {
      key: base.key + ".size",
      sym: base.sym,
      declared: NUMBER,
      constant: base.constant,
      base: base,
      prop: undefined,
    };
  }
  const declared = propertyType(t, e.name);
  if (declared === undefined || t.length === 0) return undefined;
  return {
    key: base.key + "." + e.name,
    sym: base.sym,
    declared: declared,
    constant: false,
    base: base,
    prop: e.name,
  };
}

// tsc (isMatchingReference, getAccessedPropertyName): `a[x]` is a reference when a is a variable, an
// element reference or a property reference and x names the property: a numeric literal or a constant with a number
// literal type (named by the literal, so `a[i]` with `const i = 0` is `a[0]`), or a variable that
// is never assigned (named by the variable). An element reference is never constant: tsc's
// isConstantReference requires a readonly property.
function elementRef(cx: Cx, e: Expr & { kind: "Index" }, env: Env): Ref | undefined {
  const name = indexName(cx, e.index);
  if (name === undefined) return undefined;
  const base = narrowRef(cx, e.object, env);
  if (base === undefined) return undefined;
  const elem = onlyArrayElem(base.declared);
  if (elem === undefined) return undefined;
  return {
    key: base.key + "[" + name + "]",
    sym: base.sym,
    declared: union(elem, UNDEFINED),
    constant: false,
    base: base,
    prop: undefined,
  };
}

// The type of every accepted expression contains its value, so a constant whose type is a number literal
// has that literal as its value
function indexName(cx: Cx, e: Expr): string | undefined {
  if (e.kind === "Num") return numberToString(e.value);
  if (e.kind !== "Ident") return undefined;
  const sym = refSym(cx, e);
  if (sym === undefined) return undefined;
  if (sym.isConst && sym.keyName !== undefined) return sym.keyName;
  if (isConstantName(cx, e.name, sym)) return "#" + sym.id;
  return undefined;
}

// The element type of the only array member of t; undefined if t has no or several array members
export function onlyArrayElem(t: Type): Type | undefined {
  let elem: Type | undefined = undefined;
  for (const m of t) {
    if (m.k !== "arr") continue;
    if (elem !== undefined) return undefined;
    elem = m.elem;
  }
  return elem;
}

export function bothNarrowing(a: Narrowing, b: Narrowing): Narrowing {
  if (a.k === "none") return b;
  if (b.k === "none") return a;
  return { k: "both", a: a, b: b };
}

function aliasRef(n: { key: string; declared: Type }): RefKey {
  return { key: n.key, declared: n.declared };
}

// Applies a recorded narrowing to the current types (tsc's narrowType on an inlined initializer).
// `level` is the number of aliased conditions being inlined.
export function applyNarrowing(n: Narrowing, env: Env, assumeTrue: boolean, level: number): Env {
  switch (n.k) {
    case "none":
      return cloneEnv(env);
    case "ref": {
      const out = cloneEnv(env);
      narrowKey(out, aliasRef(n), assumeTrue ? n.how : negateNarrow(n.how), true);
      return out;
    }
    case "not":
      return applyNarrowing(n.n, env, !assumeTrue, level);
    case "and": {
      const l = applyNarrowing(n.l, env, true, level);
      if (assumeTrue) return applyNarrowing(n.r, l, true, level);
      return joinEnvs([applyNarrowing(n.l, env, false, level), applyNarrowing(n.r, l, false, level)]);
    }
    case "or": {
      const l = applyNarrowing(n.l, env, false, level);
      if (!assumeTrue) return applyNarrowing(n.r, l, false, level);
      return joinEnvs([applyNarrowing(n.l, env, true, level), applyNarrowing(n.r, l, true, level)]);
    }
    case "both":
      return applyNarrowing(n.b, applyNarrowing(n.a, env, assumeTrue, level), assumeTrue, level);
    case "alias":
      if (level >= ALIAS_LEVELS) return cloneEnv(env);
      return applyNarrowing(n.n, env, assumeTrue, level + 1);
  }
}

// tsc's narrowed type of a reference may be used in place of its sound type when it contains every
// value of the sound type. Literal precision matters: a discriminant's literal selects an object's
// member, and a switch whose case values cover a literal type makes the code after it unreachable.
export function describes(ty: Type, sound: Type): boolean {
  return assignable(sound, ty);
}

export const UNTRUSTED_LENGTH =
  "tsc keeps the narrowing of 'length' after calls to push and pop, which change it, " +
  "after calls to user-defined functions, and after writes to properties named 'length'";

export const UNTRUSTED_ELEMENT = "tsc keeps the narrowing of an element where it need not describe the " +
  "value: a call to pop may have removed the element, and a call to a user-defined function or a write " +
  "to a property with the same name may have replaced the array or removed the element";

export const UNTRUSTED_SIZE = "tsc keeps the narrowing of 'size' after calls to set and delete, which " +
  "change it, after calls to user-defined functions, and after writes to properties named 'size'";

export const UNTRUSTED_NARROWING =
  "tsc keeps the narrowing where it need not describe the value: a call to a " +
  "user-defined function or a write to a property with the same name may have changed the value";

export function untrustedNarrowing(what: string, ty: Type, reason: string): string {
  return "reading " + what + " narrowed to '" + typeToString(ty) + "' is not supported here (" + reason + ")";
}
