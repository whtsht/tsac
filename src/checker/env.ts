// Environments and references: the narrowed types of references, and their invalidation where a
// reference may change.

import { Expr } from "../ast.ts";
import { numberToString } from "../sys.ts";
import { FuncSym, repOfType, VarSym } from "../tir.ts";
import {
  applyNarrow,
  assignable,
  hasMember,
  isDiscriminantProperty,
  Member,
  Narrow,
  Narrowing,
  negateNarrow,
  normalize,
  NUMBER,
  propertyType,
  removeNullish,
  Type,
  typeEquals,
  UNDEFINED,
  union,
} from "../types.ts";
import { ALIAS_LEVELS, Cx, Env, NEVER, NO_NARROWING, Writes } from "./context.ts";
import { isConstantName, lookup } from "./names.ts";

export function newEnv(): Env {
  return { dead: false, vars: new Map() };
}

export function deadEnv(): Env {
  return { dead: true, vars: new Map() };
}

export function cloneEnv(e: Env): Env {
  return { dead: e.dead, vars: new Map(e.vars) };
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
  for (const e of envs) {
    if (e.dead) continue;
    vars.push(e.vars);
  }
  if (vars.length === 0) return deadEnv();
  return { dead: false, vars: joinMaps(vars) };
}

export function assignEnv(env: Env, other: Env): void {
  env.dead = other.dead || env.dead;
  env.vars = other.vars;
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
  return a.dead === b.dead && mapEquals(a.vars, b.vars);
}

function varKey(sym: VarSym): string {
  return "" + sym.id;
}

export function varType(env: Env, sym: VarSym): Type {
  if (env.dead) return sym.declared;
  const t = env.vars.get(varKey(sym));
  return t === undefined ? sym.declared : t;
}

// The part of a reference that identifies its narrowings (see Ref)
interface RefKey {
  key: string;
  declared: Type;
}

// The members of a that are assignable to b and the members of b that are assignable to a. The
// declared type of a property reference depends on the narrowed type of its object, so it can be
// narrower than the declared type a narrowing was computed from; the narrowing applies to the current
// declared type.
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

export function refType(env: Env, ref: RefKey): Type {
  if (env.dead) return ref.declared;
  const t = env.vars.get(ref.key);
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
}

export function setVar(env: Env, sym: VarSym, t: Type): void {
  setKey(env, varKey(sym), t);
  if (sym.uninit && !env.dead) env.vars.set(assignedKey(sym), NEVER);
}

// The key in Env.vars recorded where a variable declared without an initializer (VarSym.uninit) is
// definitely assigned. A variable is never unassigned again, so calls do not discard the key.
export function assignedKey(sym: VarSym): string {
  return "=" + sym.id;
}

export function isDefinitelyAssigned(env: Env, sym: VarSym): boolean {
  return !sym.uninit || env.dead || env.vars.has(assignedKey(sym));
}

// The keys of env that record definitely assigned variables, copied into the environment where the body
// of an arrow function created at env starts
export function assignedKeys(env: Env, into: Env): void {
  for (const [k, t] of env.vars) {
    if (k.charAt(0) === "=") into.vars.set(k, t);
  }
}

// Narrows a reference by `how` when `valid`. A narrowing that is not valid need not describe the value,
// and the reference keeps its type.
function narrowKey(env: Env, ref: RefKey, how: Narrow, valid: boolean): void {
  if (env.dead || !valid) return;
  env.vars.set(ref.key, applyNarrow(refType(env, ref), how));
}

// Narrows a reference and, when it is a discriminant property `b.p`, also its object b (as tsc's
// getDiscriminantPropertyAccess does). `settled`: no call, no write to a property and no pop has been
// checked since the reference was read, so the narrowing describes the values of property and element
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
// Only variables are not changed by calls. A call can write any property and any element of an array
// whose element type includes undefined, and can remove elements.
function isChangedByCalls(key: string): boolean {
  return key.includes(".") || key.includes("[");
}

// The writes recorded for the function whose body is being checked; undefined in the top-level code,
// whose writes no call runs
function currentWrites(cx: Cx): Writes | undefined {
  const f = cx.func;
  if (f === undefined) return undefined;
  const w = cx.writes.get(f);
  if (w !== undefined) return w;
  const created: Writes = { all: false, props: new Map(), elems: false, missing: false };
  cx.writes.set(f, created);
  return created;
}

// A call of a function value can write any property of any object, remove elements of any array, and
// run an arrow function that assigns variables it does not declare. tsc keeps the narrowings of these
// variables, although the call can change their values.
export function invalidateAll(cx: Cx, env: Env): void {
  cx.invalidations += 1;
  const w = currentWrites(cx);
  if (w !== undefined) w.all = true;
  dropAll(cx, env);
}

function dropAll(cx: Cx, env: Env): void {
  for (const k of env.vars.keys()) {
    if (isChangedByCalls(k) || cx.sharedKeys.has(k)) env.vars.delete(k);
  }
}

// A call of the user-defined function fn: the narrowings that its writes and those of the functions it
// can call may change are discarded. In the first pass, where the writes are not known, all of them are.
export function invalidateCall(cx: Cx, env: Env, fn: FuncSym): void {
  cx.invalidations += 1;
  const summaries = cx.summaries;
  if (summaries === undefined) {
    dropAll(cx, env);
    return;
  }
  const w = summaries.get(fn.cname);
  if (w === undefined) return;
  if (w.all) {
    dropAll(cx, env);
    return;
  }
  for (const name of w.props.keys()) dropProperty(env, name);
  if (w.elems) dropElements(env);
  else if (w.missing) dropMissingElements(env);
}

// pop removes the last element of some array: every element reference may name that element
export function invalidateElements(cx: Cx, env: Env): void {
  cx.invalidations += 1;
  const w = currentWrites(cx);
  if (w !== undefined) w.elems = true;
  dropElements(env);
}

function dropElements(env: Env): void {
  for (const k of env.vars.keys()) {
    if (k.includes("[")) env.vars.delete(k);
  }
}

// push adds an element to some array: an element reference whose narrowed type includes undefined (or
// unknown, which absorbs it) may name that element. The other element references name elements that
// exist, which push does not change.
export function invalidateMissingElements(cx: Cx, env: Env): void {
  cx.invalidations += 1;
  const w = currentWrites(cx);
  if (w !== undefined) w.missing = true;
  dropMissingElements(env);
}

function dropMissingElements(env: Env): void {
  for (const [k, t] of env.vars) {
    if (k.charAt(k.length - 1) === "]" && (hasMember(t, "undef") || hasMember(t, "unknown"))) {
      env.vars.delete(k);
    }
  }
}

// A write to the property `name` of some object: every reference through a property of that name may
// reach the same object.
export function invalidateProperty(cx: Cx, env: Env, name: string): void {
  cx.invalidations += 1;
  const w = currentWrites(cx);
  if (w !== undefined) w.props.set(name, true);
  dropProperty(env, name);
}

// Keys join property names with "." and element names with "["; property names are identifiers, so the
// name ends where the next access starts.
function dropProperty(env: Env, name: string): void {
  const part = "." + name;
  for (const k of env.vars.keys()) {
    let at = k.indexOf(part);
    while (at >= 0) {
      const next = k.charAt(at + part.length);
      if (next === "" || next === "." || next === "[") {
        env.vars.delete(k);
        break;
      }
      at = k.indexOf(part, at + 1);
    }
  }
}

// The writes of each function including those of the functions it can call (calls, by C name, including
// the overriding methods that a call of a method can run), from the writes of the function bodies
export function summarizeWrites(
  writes: Map<string, Writes>,
  calls: Map<string, Map<string, boolean>>,
): Map<string, Writes> {
  const out = new Map<string, Writes>();
  for (const [f, w] of writes) out.set(f, copyWrites(w));
  for (const f of calls.keys()) {
    if (!out.has(f)) out.set(f, { all: false, props: new Map(), elems: false, missing: false });
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const [f, callees] of calls) {
      const w = out.get(f);
      if (w === undefined) continue;
      for (const g of callees.keys()) {
        const v = out.get(g);
        if (v !== undefined && addWrites(w, v)) changed = true;
      }
    }
  }
  return out;
}

// Whether two results of summarizeWrites are equal, given that each function's writes in a include
// those in b
export function sameWrites(a: Map<string, Writes>, b: Map<string, Writes>): boolean {
  for (const [f, w] of a) {
    const v = b.get(f);
    if (v === undefined) {
      if (w.all || w.elems || w.missing || w.props.size > 0) return false;
      continue;
    }
    if (w.all !== v.all || w.elems !== v.elems || w.missing !== v.missing) return false;
    if (w.props.size !== v.props.size) return false;
  }
  return true;
}

function copyWrites(w: Writes): Writes {
  const props = new Map<string, boolean>();
  for (const name of w.props.keys()) props.set(name, true);
  return { all: w.all, props: props, elems: w.elems, missing: w.missing };
}

// Adds the writes `from` to `into`; true if `into` changed
export function addWrites(into: Writes, from: Writes): boolean {
  let changed = false;
  if (from.all && !into.all) {
    into.all = true;
    changed = true;
  }
  if (from.elems && !into.elems) {
    into.elems = true;
    changed = true;
  }
  if (from.missing && !into.missing) {
    into.missing = true;
    changed = true;
  }
  for (const name of from.props.keys()) {
    if (into.props.has(name)) continue;
    into.props.set(name, true);
    changed = true;
  }
  return changed;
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
// `constant` tells whether aliased conditions apply to it (see memberRef for how this differs from tsc's
// isConstantReference).
// For a property reference `b.p`, base is the reference b and prop is p. Its declared type is the
// type of p in the narrowed type of b.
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
// property reference. An aliased condition applies only to a reference whose value does not change
// after the condition: of the properties, only the `length` of a constant string. tsc's
// isConstantReference also accepts the `size` of a constant Map, which is readonly but changed by set
// and delete.
function memberRef(cx: Cx, e: Expr & { kind: "Member" }, env: Env): Ref | undefined {
  const base = narrowRef(cx, e.object, env);
  if (base === undefined) return undefined;
  const t = removeNullish(refType(env, base));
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
      constant: false,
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
