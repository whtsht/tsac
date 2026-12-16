import { CHAIN_BASE, Expr } from "../ast.ts";
import { numberToString } from "../sys.ts";
import { elemRepOfType, FuncSym, Rep, repOfType, VarSym } from "../tir.ts";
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
  typeToString,
  UNDEFINED,
  union,
} from "../types.ts";
import { ALIAS_LEVELS, Cx, Env, NEVER, NO_NARROWING, VarWrite, Writes } from "./context.ts";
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

interface RefKey {
  key: string;
  declared: Type;
}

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

export function setKey(env: Env, key: string, t: Type): void {
  if (env.dead) return;
  env.vars.set(key, t);
  deleteBelow(env.vars, key);
}

export function setVar(env: Env, sym: VarSym, t: Type): void {
  setKey(env, varKey(sym), t);
  if (sym.uninit && !env.dead) env.vars.set(assignedKey(sym), NEVER);
}

export function assignedKey(sym: VarSym): string {
  return "=" + sym.id;
}

export function isDefinitelyAssigned(env: Env, sym: VarSym): boolean {
  return !sym.uninit || env.dead || env.vars.has(assignedKey(sym));
}

export function assignedKeys(env: Env, into: Env): void {
  for (const [k, t] of env.vars) {
    if (k.charAt(0) === "=") into.vars.set(k, t);
  }
}

function narrowKey(env: Env, ref: RefKey, how: Narrow, valid: boolean): void {
  if (env.dead || !valid) return;
  env.vars.set(ref.key, applyNarrow(refType(env, ref), how));
}

export function narrowIn(env: Env, ref: Ref, how: Narrow, settled: boolean): void {
  narrowKey(env, ref, how, settled || !isChangedByCalls(ref.key));
  const base = discriminantBase(ref);
  if (base !== undefined && ref.prop !== undefined) {
    narrowKey(env, base, { k: "disc", prop: ref.prop, how: how }, settled || !isChangedByCalls(base.key));
  }
}

function discriminantBase(ref: Ref): Ref | undefined {
  if (ref.base === undefined || ref.prop === undefined) return undefined;
  return isDiscriminantProperty(ref.base.declared, ref.prop) ? ref.base : undefined;
}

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

function isChangedByCalls(key: string): boolean {
  return key.includes(".") || key.includes("[");
}

function currentWrites(cx: Cx): Writes | undefined {
  const f = cx.func;
  if (f === undefined) return undefined;
  const w = cx.writes.get(f);
  if (w !== undefined) return w;
  const created: Writes = { all: false, props: new Map(), elems: false, missing: false };
  cx.writes.set(f, created);
  return created;
}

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

export function noteWrite(cx: Cx, sym: VarSym, t: Type): void {
  const log = cx.assignedLog;
  if (log !== undefined) log.push({ sym: sym, ty: t });
}

export function forgetWrites(cx: Cx, env: Env, writes: VarWrite[]): void {
  if (env.dead) return;
  for (const w of writes) {
    const key = varKey(w.sym);
    const t = env.vars.get(key);
    if (t !== undefined) env.vars.set(key, union(t, w.ty));
    deleteBelow(env.vars, key);
  }
  dropAll(cx, env);
}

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

export function invalidateProperty(cx: Cx, env: Env, name: string): void {
  cx.invalidations += 1;
  const w = currentWrites(cx);
  if (w !== undefined) w.props.set(name, true);
  dropProperty(env, name);
}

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

export interface Ref {
  key: string;
  sym: VarSym;
  declared: Type;
  constant: boolean;
  base: Ref | undefined;
  prop: string | undefined;
}

// The reference that an optional chain `a?.b.c` shares with `a.b.c`, as TypeScript's isMatchingReference
// treats a property access with `?.` as the access without it. The chain's rest reads its object through
// CHAIN_BASE; a rest that is not a property or element access chain has no such reference.
export function replaceChainBase(e: Expr, object: Expr): Expr | undefined {
  switch (e.kind) {
    case "Ident":
      return e.name === CHAIN_BASE ? object : undefined;
    case "Member": {
      const inner = replaceChainBase(e.object, object);
      return inner === undefined ? undefined : { kind: "Member", object: inner, name: e.name, pos: e.pos };
    }
    case "Index": {
      const inner = replaceChainBase(e.object, object);
      return inner === undefined ? undefined : { kind: "Index", object: inner, index: e.index, pos: e.pos };
    }
    case "OptChain": {
      const inner = replaceChainBase(e.object, object);
      return inner === undefined ? undefined : { kind: "OptChain", object: inner, rest: e.rest, pos: e.pos };
    }
    default:
      return undefined;
  }
}

export function narrowRef(cx: Cx, e: Expr, env: Env): Ref | undefined {
  const u = refTarget(e);
  if (u.kind === "OptChain") {
    const plain = replaceChainBase(u.rest, u.object);
    return plain === undefined ? undefined : narrowRef(cx, plain, env);
  }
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

function elementRef(cx: Cx, e: Expr & { kind: "Index" }, env: Env): Ref | undefined {
  const name = indexName(cx, e.index);
  if (name === undefined) return undefined;
  const base = narrowRef(cx, e.object, env);
  if (base === undefined) return undefined;
  const read = readElement(base.declared, name);
  if (typeof read === "string") return undefined;
  return {
    key: base.key + "[" + name + "]",
    sym: base.sym,
    declared: read.partial ? union(read.ty, UNDEFINED) : read.ty,
    constant: false,
    base: base,
    prop: undefined,
  };
}

export function indexName(cx: Cx, e: Expr): string | undefined {
  if (e.kind === "Num") return numberToString(e.value);
  if (e.kind !== "Ident") return undefined;
  const sym = refSym(cx, e);
  if (sym === undefined) return undefined;
  if (sym.isConst && sym.keyName !== undefined) return sym.keyName;
  if (isConstantName(cx, e.name, sym)) return "#" + sym.id;
  return undefined;
}

// The value of a string of decimal digits, and undefined for any other string.
function integerValue(s: string): number | undefined {
  if (s.length === 0) return undefined;
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 48 || c > 57) return undefined;
    n = n * 10 + (c - 48);
  }
  return n;
}

export interface ElementRead {
  // The type of the element, without undefined.
  ty: Type;
  // The representation of the elements of the arrays.
  rep: Rep;
  // Whether the read can produce undefined: some array has no element at the index.
  partial: boolean;
}

// The element of an array type or a union of array types at an index. The index is a numeric literal when
// name is the canonical string of a non-negative integer. A tuple has the type of its element there, and
// as in TypeScript a member of a union of tuples that has no such element reads undefined. The arrays of a
// union must store their elements in one representation to be read by one operation. Returns the reason
// when the type has no element there.
export function readElement(t: Type, name: string | undefined): ElementRead | string {
  const index = name === undefined ? undefined : integerValue(name);
  let ty: Type = [];
  let rep: Rep | undefined = undefined;
  let partial = false;
  let tuples = 0;
  let arrays = 0;
  for (const m of t) {
    if (m.k !== "arr") continue;
    const r = elemRepOfType(m.elem);
    if (rep !== undefined && rep !== r) {
      return "element access on a union of array types is not supported (the elements have different representations)";
    }
    rep = r;
    arrays += 1;
    if (m.tuple !== undefined && index !== undefined) {
      tuples += 1;
      const e = m.tuple[index];
      if (e === undefined) partial = true;
      else ty = union(ty, e);
    } else {
      ty = union(ty, m.elem);
      partial = true;
    }
  }
  if (rep === undefined) return "element access on a type that is not an array is not supported";
  if (tuples === arrays && ty.length === 0) {
    return "Tuple type '" + typeToString(t) + "' has no element at index " + index + ".";
  }
  return { ty: ty, rep: rep, partial: partial };
}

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
