// Type checker. Resolves names, checks types and produces the typed IR.
//
// Narrowing is flow-sensitive, as in tsc: an environment maps each variable to its narrowed type at
// the current program point. Conditions produce one environment for the true branch and one for the
// false branch; branches are joined by union; loops are iterated until the loop-head environment
// stops changing. tsac tracks literal types so that it rejects comparisons tsc rejects (TS2367).
// Iterations used to compute a loop fixed point run in "dry" mode: their diagnostics are discarded
// and only the final pass reports errors and produces IR.
//
// Besides variables, tsc narrows property references such as `a.length` and `o.p`. An assignment to
// `a` discards that narrowing, but a call such as `a.push(1)` does not, although it changes the
// length. tsac reproduces this so that it rejects the comparisons tsc rejects, and keeps a second set
// of narrowings that describe the values (Env.sound). A read is accepted only where tsc's narrowed
// type contains every value of the sound type, so the type of every accepted expression contains its
// value. This includes literal types: a discriminant's literal selects an object's member, and an
// exhaustive switch makes the code after it unreachable.
//
// tsc also narrows through a `const` whose initializer is a condition (`const c = x === 1; if (c)`
// narrows x), but only references it considers constant: `const` variables, and parameters and `let`
// variables that are never assigned. Whether a variable is assigned anywhere is known only after the
// whole program is seen, so the checker runs twice: the first pass collects assigned variables.

import { Expr, FuncDecl, Stmt, TypeDecl, TypeNode, VarDecl } from "./ast.ts";
import { Diag } from "./diag.ts";
import { numberToString } from "./sys.ts";
import {
  CmpOp,
  FuncSym,
  hasSideEffect,
  Layout,
  LValue,
  Rep,
  repOfType,
  TExpr,
  TFunc,
  TProgram,
  TStmt,
  VarSym,
} from "./tir.ts";
import {
  applyNarrow,
  arrayElem,
  arrayOf,
  assignable,
  assignableCovariant,
  assignmentReduced,
  BOOLEAN,
  boolLit,
  canBeFalsy,
  canBeTruthy,
  equalityComparable,
  falsyPart,
  findProp,
  hasMember,
  isBooleanType,
  isDiscriminantProperty,
  isExhaustiveSwitch,
  isLiteralTypeTsc,
  isNumberType,
  Member,
  Narrow,
  narrowByTruthiness,
  Narrowing,
  negateNarrow,
  normalize,
  NUMBER,
  numLit,
  objToString,
  ObjType,
  propertyType,
  removeUndefined,
  soundNarrow,
  STRING,
  strLit,
  truthyPart,
  Type,
  typeEquals,
  TYPEOF_RESULT,
  typeofImplied,
  typesComparable,
  typeToString,
  UNDEFINED,
  union,
  UNKNOWN,
  widen,
} from "./types.ts";

type Binding = { k: "var"; sym: VarSym } | { k: "func"; fn: FuncSym };

interface Scope {
  names: Map<string, Binding>;
  parent: Scope | undefined;
}

interface Env {
  // True when the program point is unreachable
  dead: boolean;
  // tsc's narrowed types of references (keys: see Ref); a missing entry means the declared type
  vars: Map<string, Type>;
  // Narrowed types that describe the values. They are created like tsc's, but only through trusted
  // references, and are also discarded where a reference below a property may change while tsc keeps
  // its narrowing: at calls to user-defined functions (all property references) and at writes to a
  // property (all references through a property of that name, which may be the same object).
  // Each entry is a supertype of the entry in vars.
  sound: Map<string, Type>;
}

// A loop or a switch statement: the environments at its break statements and, for a loop, at its
// continue statements
interface LoopCtx {
  breaks: Env[];
  conts: Env[];
  isSwitch: boolean;
}

interface Cx {
  diags: Diag[];
  dry: number;
  scope: Scope;
  loops: LoopCtx[];
  // Name of the function whose body is being checked; undefined for the top-level code
  func: string | undefined;
  // For the check of top-level calls (checkTopLevelCalls): the position of each top-level
  // variable (by VarSym.id) among the top-level declarations, the number of top-level declarations
  // checked so far, the top-level variables each function reads, the functions each function
  // calls, and the calls in the top-level code
  topOrder: Map<number, number>;
  topDone: number;
  reads: Map<string, VarSym[]>;
  calls: Map<string, string[]>;
  topCalls: TopCall[];
  // Return type of the current function; undefined means void
  ret: Type | undefined;
  nextId: number;
  // Declaration positions (VarSym.declPos) of variables that are assigned after their declaration
  assigned: Map<string, boolean>;
  // Interfaces and type aliases by name (types have their own namespace)
  types: Map<string, TypeEntry>;
  // Object types whose properties are not resolved yet (see resolveType)
  pending: PendingObj[];
  nextObjId: number;
  // Number of array element types being resolved (see resolveTypeNode)
  arrayDepth: number;
  // Number of invalidations of sound narrowings (see invalidateAll) checked so far
  invalidations: number;
}

interface TypeEntry {
  decl: TypeDecl;
  // undefined until resolved
  type: Type | undefined;
  resolving: boolean;
  // Cx.arrayDepth when the resolution started
  depth: number;
}

interface PendingObj {
  obj: ObjType;
  node: TypeNode & { kind: "TObject" };
}

// A call in the top-level code; done is Cx.topDone at the call
interface TopCall {
  callee: string;
  pos: number;
  done: number;
}

interface Checked {
  e: TExpr;
  ty: Type;
  rep: Rep;
}

interface CondResult {
  e: TExpr;
  ty: Type;
  rep: Rep;
  t: Env;
  f: Env;
  n: Narrowing;
}

const NEVER: Type = [];
const NO_NARROWING: Narrowing = { k: "none" };
// Maximum number of aliased conditions tsc inlines into one another
const ALIAS_LEVELS = 5;

function report(cx: Cx, pos: number, message: string): void {
  if (cx.dry === 0) cx.diags.push({ pos: pos, message: message });
}

// ---- Environments ----

function newEnv(): Env {
  return { dead: false, vars: new Map(), sound: new Map() };
}

function deadEnv(): Env {
  return { dead: true, vars: new Map(), sound: new Map() };
}

function cloneEnv(e: Env): Env {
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

function joinEnvs(envs: Env[]): Env {
  const live: Env[] = [];
  for (const e of envs) {
    if (!e.dead) live.push(e);
  }
  if (live.length === 0) return deadEnv();
  return {
    dead: false,
    vars: joinMaps(live.map((e) => e.vars)),
    sound: joinMaps(live.map((e) => e.sound)),
  };
}

// Replaces the state of env with that of other
function assignEnv(env: Env, other: Env): void {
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

function envEquals(a: Env, b: Env): boolean {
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
function trustedVarType(cx: Cx, env: Env, sym: VarSym, pos: number): Type | undefined {
  const ty = typeOfVar(env, sym);
  if (describes(ty, soundType(env, { key: varKey(sym), declared: sym.declared, distrust: undefined }))) {
    return ty;
  }
  report(cx, pos, untrustedNarrowing("a variable", ty, undefined, UNTRUSTED_VALUE));
  return undefined;
}

const UNTRUSTED_VALUE = "tsc narrowed it by comparing it with a value whose type need not contain the " +
  "value";

// The part of a reference that identifies its narrowings (see Ref)
interface RefKey {
  key: string;
  declared: Type;
  distrust: string | undefined;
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
function refType(env: Env, ref: RefKey): Type {
  if (env.dead) return ref.declared;
  const t = env.vars.get(ref.key);
  return t === undefined ? ref.declared : intersect(t, ref.declared);
}

// The type of a reference that describes its value (see Env.sound)
function soundType(env: Env, ref: RefKey): Type {
  if (env.dead || ref.distrust !== undefined) return ref.declared;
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
// (tsc: containsMatchingReference). `sound`: the key names the assigned location (Ref.distrust).
function setKey(env: Env, key: string, t: Type, sound: boolean): void {
  if (env.dead) return;
  env.vars.set(key, t);
  deleteBelow(env.vars, key);
  if (sound) env.sound.set(key, t);
  else env.sound.delete(key);
  deleteBelow(env.sound, key);
}

function setVar(env: Env, sym: VarSym, t: Type): void {
  setKey(env, varKey(sym), t, true);
}

// Narrows a reference: its type in vars is narrowed by `how`, and so is its sound type when `sound` is
// true. When `sound` is false the sound type is kept, as the narrowing need not describe the value.
function narrowKey(env: Env, ref: RefKey, how: Narrow, sound: boolean): void {
  if (env.dead) return;
  const cur = soundType(env, ref);
  env.vars.set(ref.key, applyNarrow(refType(env, ref), how));
  if (sound && ref.distrust === undefined) env.sound.set(ref.key, applyNarrow(cur, soundNarrow(how)));
}

// Narrows a reference and, when it is a discriminant property `b.p`, also its object b (tsc's
// getDiscriminantPropertyAccess). `settled`: no call and no write to a property has been checked since
// the reference was read, so the narrowing describes the values of property references.
function narrowIn(env: Env, ref: Ref, how: Narrow, settled: boolean): void {
  narrowKey(env, ref, how, settled || !isPropertyKey(ref.key));
  const base = discriminantBase(ref);
  if (base !== undefined && ref.prop !== undefined) {
    narrowKey(env, base, { k: "disc", prop: ref.prop, how: how }, settled || !isPropertyKey(base.key));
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
function refNarrowing(ref: Ref, how: Narrow): Narrowing {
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

// Property references, the keys that contain a property access (variables and the elements of
// variables are not changed by calls or by writes to properties; elements are never removed)
function isPropertyKey(key: string): boolean {
  return key.includes(".");
}

// A call to a user-defined function can write any property of any object
function invalidateAll(cx: Cx, env: Env): void {
  cx.invalidations += 1;
  for (const k of env.sound.keys()) {
    if (isPropertyKey(k)) env.sound.delete(k);
  }
}

// A write to the property `name` of some object: every reference through a property of that name may
// reach the same object. Keys join property names with "." and element names with "["; property names
// are identifiers, so the name ends where the next access starts.
function invalidateProperty(cx: Cx, env: Env, name: string): void {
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

// ---- Names ----

function lookup(cx: Cx, name: string): Binding | undefined {
  let s: Scope | undefined = cx.scope;
  while (s !== undefined) {
    const b = s.names.get(name);
    if (b !== undefined) return b;
    s = s.parent;
  }
  return undefined;
}

function newVarSym(cx: Cx, name: string, isConst: boolean, isTopLevel: boolean, declPos: number): VarSym {
  const id = cx.nextId;
  cx.nextId += 1;
  return {
    id: id,
    name: name,
    declared: NEVER,
    isConst: isConst,
    isTopLevel: isTopLevel,
    ready: false,
    cname: "v_" + name + "_" + id,
    declPos: declPos,
    alias: undefined,
    keyName: undefined,
    keyTrusted: false,
    global: false,
  };
}

// tsc's isConstantVariable, or a parameter or `let` variable for which isSymbolAssigned is false
function isConstantSym(cx: Cx, sym: VarSym): boolean {
  return sym.isConst || !cx.assigned.has("" + sym.declPos);
}

// Block-scoped declarations are visible in the whole block, so they are registered before the
// statements are checked. A reference that reaches a declaration before it is checked is a use
// before declaration (which tsc reports and which would throw a ReferenceError at run time).
function predeclare(cx: Cx, scope: Scope, stmts: Stmt[], isTopLevel: boolean): void {
  for (const s of stmts) {
    if (s.kind !== "VarDecl") continue;
    if (scope.names.has(s.name)) {
      report(cx, s.pos, "Cannot redeclare block-scoped variable '" + s.name + "'.");
      continue;
    }
    const sym = newVarSym(cx, s.name, s.decl === "const", isTopLevel, s.pos);
    scope.names.set(s.name, { k: "var", sym: sym });
    if (isTopLevel) cx.topOrder.set(sym.id, cx.topOrder.size);
  }
}

// ---- Types ----

// Names that tsc does not allow as interface or type alias names
const BUILTIN_TYPE_NAMES: string[] = [
  "number",
  "string",
  "boolean",
  "undefined",
  "void",
  "unknown",
  "any",
  "never",
  "object",
  "symbol",
  "bigint",
];

// Registers the interfaces and type aliases and resolves them. An object type is created before its
// properties are resolved, so that properties can refer to the type itself or to types declared
// later. A type alias that refers to itself other than through an object type is circular.
function declareTypes(cx: Cx, stmts: Stmt[]): void {
  for (const s of stmts) {
    if (s.kind !== "TypeDecl") continue;
    if (BUILTIN_TYPE_NAMES.includes(s.name)) {
      report(cx, s.pos, (s.isInterface ? "Interface" : "Type alias") + " name cannot be '" + s.name + "'.");
      continue;
    }
    const prev = cx.types.get(s.name);
    if (prev !== undefined) {
      if (prev.decl.isInterface && s.isInterface) {
        report(cx, s.pos, "declaration merging of interfaces is not supported");
      } else {
        report(cx, s.pos, "Duplicate identifier '" + s.name + "'.");
      }
      continue;
    }
    cx.types.set(s.name, { decl: s, type: undefined, resolving: false, depth: 0 });
  }
  for (const entry of cx.types.values()) {
    if (entry.type === undefined) resolveEntry(cx, entry);
  }
  resolvePending(cx);
}

function resolveEntry(cx: Cx, entry: TypeEntry): void {
  const node = entry.decl.type;
  if (node.kind === "TObject") {
    entry.type = [{ k: "obj", obj: newObjType(cx, entry.decl.name, node) }];
    return;
  }
  entry.resolving = true;
  entry.depth = cx.arrayDepth;
  const t = resolveTypeNode(cx, node);
  entry.resolving = false;
  if (entry.type === undefined) entry.type = t;
}

function newObjType(cx: Cx, name: string | undefined, node: TypeNode & { kind: "TObject" }): ObjType {
  const obj: ObjType = { id: cx.nextObjId, name: name, props: [], ready: false };
  cx.nextObjId += 1;
  cx.pending.push({ obj: obj, node: node });
  return obj;
}

function resolvePending(cx: Cx): void {
  // Resolving properties can add object types to the list
  for (let i = 0; i < cx.pending.length; i++) {
    const p = cx.pending[i];
    if (p === undefined) break;
    const names: string[] = [];
    for (const sig of p.node.props) {
      if (names.includes(sig.name)) {
        report(cx, sig.pos, "Duplicate identifier '" + sig.name + "'.");
        continue;
      }
      names.push(sig.name);
      p.obj.props.push({ name: sig.name, type: resolveTypeNode(cx, sig.type) });
    }
    if (p.node.props.length === 0) {
      report(
        cx,
        p.node.pos,
        "object types without properties are not supported (tsc's '{}' accepts every value except null " +
          "and undefined)",
      );
    }
    p.obj.ready = true;
  }
  cx.pending = [];
}

// Resolves a type annotation, including the properties of the object types in it
function resolveType(cx: Cx, t: TypeNode): Type {
  const out = resolveTypeNode(cx, t);
  resolvePending(cx);
  return out;
}

// The object types created here are resolved later by resolvePending
function resolveTypeNode(cx: Cx, t: TypeNode): Type {
  if (t.kind === "TArray") {
    cx.arrayDepth += 1;
    const elem = resolveTypeNode(cx, t.elem);
    cx.arrayDepth -= 1;
    return arrayOf(elem);
  }
  if (t.kind === "TObject") return [{ k: "obj", obj: newObjType(cx, undefined, t) }];
  if (t.kind === "TRef") {
    const entry = cx.types.get(t.name);
    if (entry === undefined) {
      report(cx, t.pos, "Cannot find name '" + t.name + "'.");
      return NUMBER;
    }
    if (entry.type !== undefined) return entry.type;
    if (entry.resolving) {
      // tsc resolves array element types lazily, so it accepts `type A = A[] | undefined`
      if (cx.arrayDepth > entry.depth) {
        report(cx, t.pos, "a type alias that refers to itself through an array type is not supported yet");
      } else {
        report(cx, entry.decl.pos, "Type alias '" + t.name + "' circularly references itself.");
      }
      entry.type = NUMBER;
      return NUMBER;
    }
    resolveEntry(cx, entry);
    return entry.type === undefined ? NUMBER : entry.type;
  }
  if (t.kind === "TPrim") {
    if (t.name === "number") return NUMBER;
    if (t.name === "boolean") return BOOLEAN;
    if (t.name === "string") return STRING;
    if (t.name === "undefined") return UNDEFINED;
    if (t.name === "unknown" || t.name === "any") return UNKNOWN;
    if (t.name === "void") {
      report(cx, t.pos, "'void' is only allowed as a return type");
      return NUMBER;
    }
    report(cx, t.pos, "type '" + t.name + "' is not supported yet");
    return NUMBER;
  }
  if (t.kind === "TStr") return strLit(t.value);
  if (t.kind === "TNum") return numLit(t.value);
  if (t.kind === "TBool") return boolLit(t.value);
  let out: Type = NEVER;
  for (const m of t.types) out = union(out, resolveTypeNode(cx, m));
  return out;
}

// Storage layout of objects created with type o: the properties in declaration order
function layoutOf(o: ObjType): Layout {
  const fields: { name: string; rep: Rep }[] = [];
  const parts: string[] = [];
  for (const p of o.props) {
    const rep = repOfType(p.type);
    fields.push({ name: p.name, rep: rep });
    parts.push(p.name + ":" + rep);
  }
  return { id: parts.join(","), fields: fields };
}

// Appended to "not assignable" diagnostics when tsc accepts the assignment
function invarianceNote(s: Type, t: Type): string {
  if (!assignableCovariant(s, t)) return "";
  return " tsac requires corresponding properties to have identical types (tsc relates them covariantly, " +
    "which lets a write through one type break the other)";
}

// ---- Expressions ----

function errorResult(): Checked {
  return { e: { k: "num", v: 0 }, ty: NEVER, rep: "f64" };
}

// Converts a checked value to the representation of the location it is stored in. Unboxing is only
// requested where the static type guarantees the tag. Other mismatches occur only together with a
// reported type error.
function coerce(r: Checked, rep: Rep): TExpr {
  if (r.rep === rep || rep === "void" || r.rep === "void") return r.e;
  if (rep === "val") return { k: "box", e: r.e };
  if (r.rep === "val") return { k: "unbox", rep: rep, e: r.e };
  return r.e;
}

function coerceTo(r: Checked, t: Type): TExpr {
  return coerce(r, repOfType(t));
}

// tsc accepts any use of a value of type never, but the value of a narrowed reference can exist at
// run time: tsc does not undo the narrowing of `a.length` when `a.push` changes the length. For a
// variable, never means the code is unreachable, but its C representation still has to fit.
function neverMessage(what: string): string {
  return what + " has type 'never' here; tsac does not support using such a value";
}

// Whether the expression failed to check (its error is already reported)
function failed(r: Checked): boolean {
  return r.ty.length === 0 && r.e.k === "num";
}

// Message for a property access or method call on `r` that tsc rejects before looking at the
// property because the value can be undefined
function receiverError(r: Checked): string | undefined {
  if (hasMember(r.ty, "unknown")) return "Object is of type 'unknown'.";
  if (hasMember(r.ty, "undef")) return "Object is possibly 'undefined'.";
  return undefined;
}

function unparen(e: Expr): Expr {
  let cur = e;
  while (cur.kind === "Paren") cur = cur.expr;
  return cur;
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
// `distrust` is set when the key may name another location than the one the reference reaches, so
// that the narrowings recorded under the key need not describe it; it gives the reason. It extends to
// the references below.
// For a property reference `b.p`, base is the reference b and prop is p. Its declared type is the
// type of p in tsc's narrowed type of b. A property is read only after its object is read, and that
// read is accepted only when tsc's type of the object contains its sound type (describes).
interface Ref {
  key: string;
  sym: VarSym;
  declared: Type;
  constant: boolean;
  distrust: string | undefined;
  base: Ref | undefined;
  prop: string | undefined;
}

const UNTRUSTED_INDEX =
  "tsc names the element by the literal type of the index, which comes from a narrowed " +
  "type that need not be the index's value";

function narrowRef(cx: Cx, e: Expr, env: Env): Ref | undefined {
  const u = refTarget(e);
  if (u.kind === "Member") return memberRef(cx, u, env);
  if (u.kind === "Index") return elementRef(cx, u, env);
  const sym = refSym(cx, u);
  if (sym === undefined) return undefined;
  return {
    key: varKey(sym),
    sym: sym,
    declared: sym.declared,
    constant: isConstantSym(cx, sym),
    distrust: undefined,
    base: undefined,
    prop: undefined,
  };
}

// tsc (isMatchingReference): `o.p` is a reference when o is a variable, an element reference or a
// property reference. A property reference is never constant: tsc's isConstantReference requires a
// readonly property, and Array's `length` is not readonly.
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
      distrust: base.distrust,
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
    distrust: base.distrust,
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
    key: base.key + "[" + name.name + "]",
    sym: base.sym,
    declared: union(elem, UNDEFINED),
    constant: false,
    distrust: base.distrust !== undefined ? base.distrust : name.trusted ? undefined : UNTRUSTED_INDEX,
    base: base,
    prop: undefined,
  };
}

function indexName(cx: Cx, e: Expr): { name: string; trusted: boolean } | undefined {
  if (e.kind === "Num") return { name: numberToString(e.value), trusted: true };
  if (e.kind !== "Ident") return undefined;
  const sym = refSym(cx, e);
  if (sym === undefined) return undefined;
  if (sym.isConst && sym.keyName !== undefined) return { name: sym.keyName, trusted: sym.keyTrusted };
  if (isConstantSym(cx, sym)) return { name: "#" + sym.id, trusted: true };
  return undefined;
}

// The element type of the only array member of t; undefined if t has no or several array members
function onlyArrayElem(t: Type): Type | undefined {
  let elem: Type | undefined = undefined;
  for (const m of t) {
    if (m.k !== "arr") continue;
    if (elem !== undefined) return undefined;
    elem = m.elem;
  }
  return elem;
}

function bothNarrowing(a: Narrowing, b: Narrowing): Narrowing {
  if (a.k === "none") return b;
  if (b.k === "none") return a;
  return { k: "both", a: a, b: b };
}

// Aliased conditions narrow only constant references (variables), whose keys are trusted
function aliasRef(n: { key: string; declared: Type }): RefKey {
  return { key: n.key, declared: n.declared, distrust: undefined };
}

// Applies a recorded narrowing to the current types (tsc's narrowType on an inlined initializer).
// `level` is the number of aliased conditions being inlined.
function applyNarrowing(n: Narrowing, env: Env, assumeTrue: boolean, level: number): Env {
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

function assignsTo(e: Expr, name: string): boolean {
  switch (e.kind) {
    case "Num":
    case "Str":
    case "Bool":
    case "Ident":
      return false;
    case "Paren":
      return assignsTo(e.expr, name);
    case "ArrayLit":
      return e.elems.some((x) => assignsTo(x, name));
    case "ObjectLit":
      return e.props.some((p) => assignsTo(p.value, name));
    case "Unary":
      return assignsTo(e.operand, name);
    case "Update":
      return (e.target.kind === "Ident" && e.target.name === name) || assignsTo(e.target, name);
    case "Binary":
      return assignsTo(e.left, name) || assignsTo(e.right, name);
    case "Assign":
      return (e.target.kind === "Ident" ? e.target.name === name : assignsTo(e.target, name)) ||
        assignsTo(e.value, name);
    case "Call":
      return assignsTo(e.callee, name) || e.args.some((x) => assignsTo(x, name));
    case "Member":
      return assignsTo(e.object, name);
    case "Index":
      return assignsTo(e.object, name) || assignsTo(e.index, name);
    case "As":
      return assignsTo(e.expr, name);
  }
}

function requireNumber(cx: Cx, r: Checked, pos: number): void {
  if (!isNumberType(r.ty)) {
    report(
      cx,
      pos,
      "An arithmetic operand must be of type 'number' (got '" + typeToString(r.ty) + "').",
    );
  }
}

function requireBoolean(cx: Cx, ty: Type, pos: number): void {
  if (!isBooleanType(ty)) {
    report(
      cx,
      pos,
      "a condition must be of type 'boolean' (got '" + typeToString(ty) +
        "'); tsac does not convert other types to boolean",
    );
  }
}

function notType(t: Type): Type {
  const truthy = canBeTruthy(t);
  const falsy = canBeFalsy(t);
  if (truthy && !falsy) return boolLit(false);
  if (falsy && !truthy) return boolLit(true);
  return BOOLEAN;
}

function writableVar(cx: Cx, target: Expr): VarSym | undefined {
  if (target.kind !== "Ident") {
    report(cx, target.pos, "invalid assignment target");
    return undefined;
  }
  const b = lookup(cx, target.name);
  if (b === undefined) {
    report(cx, target.pos, "Cannot find name '" + target.name + "'.");
    return undefined;
  }
  if (b.k === "func") {
    report(cx, target.pos, "Cannot assign to '" + target.name + "' because it is a function.");
    return undefined;
  }
  const sym = b.sym;
  if (!sym.ready) {
    report(cx, target.pos, "Block-scoped variable '" + target.name + "' used before its declaration.");
    return undefined;
  }
  if (sym.isTopLevel && cx.func !== undefined && !sym.isConst) {
    report(cx, target.pos, "referencing top-level 'let' variables from functions is not supported yet");
    return undefined;
  }
  if (sym.isConst) {
    report(cx, target.pos, "Cannot assign to '" + target.name + "' because it is a constant.");
    return undefined;
  }
  cx.assigned.set("" + sym.declPos, true);
  return sym;
}

// The target of an assignment or update: the location, its declared type, its narrowed type before
// the assignment, and the variable or the property reference whose narrowing the assignment replaces
interface Target {
  lv: LValue;
  declared: Type;
  current: Type;
  sym: VarSym | undefined;
  ref: Ref | undefined;
}

// For a property, the object expression is checked here, before the assigned value, as JavaScript
// evaluates it first
function checkTarget(cx: Cx, target: Expr, env: Env): Target | undefined {
  if (target.kind === "Index") {
    report(cx, target.pos, "assignment to elements is not supported yet");
    return undefined;
  }
  if (target.kind === "Member") {
    const obj = checkExpr(cx, target.object, env, false);
    if (failed(obj)) return undefined;
    if (obj.rep === "arr" && target.name === "length") {
      report(
        cx,
        target.pos,
        "assignment to 'length' is not supported (it can create holes or remove elements)",
      );
      return undefined;
    }
    if (obj.rep === "str" && target.name === "length") {
      report(cx, target.pos, "Cannot assign to 'length' because it is a read-only property.");
      return undefined;
    }
    const found = propertyOf(cx, obj, target);
    if (found === undefined) return undefined;
    if (!found.uniform) {
      report(
        cx,
        target.pos,
        "assignment to property '" + target.name + "' of type '" + typeToString(obj.ty) + "' is not " +
          "supported: its type differs among the members, so a write could make an object's property " +
          "disagree with the member it was created as",
      );
      return undefined;
    }
    const ref = narrowRef(cx, target, env);
    return {
      lv: { k: "prop", obj: obj.e, layout: found.layout, name: target.name, rep: found.rep },
      declared: found.type,
      current: ref === undefined ? found.type : refType(env, ref),
      sym: undefined,
      ref: ref,
    };
  }
  const sym = writableVar(cx, target);
  if (sym === undefined) return undefined;
  const current = trustedVarType(cx, env, sym, target.pos);
  if (current === undefined) return undefined;
  return {
    lv: { k: "var", sym: sym },
    declared: sym.declared,
    current: current,
    sym: sym,
    ref: undefined,
  };
}

function afterAssign(cx: Cx, env: Env, target: Target, t: Type): void {
  if (target.lv.k === "prop") invalidateProperty(cx, env, target.lv.name);
  if (target.sym !== undefined) setVar(env, target.sym, t);
  else if (target.ref !== undefined) setKey(env, target.ref.key, t, target.ref.distrust === undefined);
}

// Property `name` of obj, whose type is not a string or an array: the layout to access it through
// (undefined for a union of object types), the union of its types in the members, its representation,
// which every member must share, and whether its type is identical in every member
interface FoundProp {
  layout: Layout | undefined;
  type: Type;
  rep: Rep;
  uniform: boolean;
}

function propertyOf(cx: Cx, obj: Checked, e: Expr & { kind: "Member" }): FoundProp | undefined {
  const recvErr = receiverError(obj);
  if (recvErr !== undefined) {
    report(cx, e.pos, recvErr);
    return undefined;
  }
  const objs: ObjType[] = [];
  for (const m of obj.ty) {
    if (m.k === "obj") objs.push(m.obj);
  }
  if (objs.length === 0 || objs.length !== obj.ty.length) {
    report(
      cx,
      e.pos,
      "property '" + e.name + "' is not supported on type '" + typeToString(widen(obj.ty)) + "'",
    );
    return undefined;
  }
  let type: Type = NEVER;
  let first: Type | undefined = undefined;
  let uniform = true;
  let rep: Rep | undefined = undefined;
  for (const o of objs) {
    const p = findProp(o, e.name);
    if (p === undefined) {
      const owner = objs.length === 1 ? objToString(o) : typeToString(obj.ty);
      report(cx, e.pos, "Property '" + e.name + "' does not exist on type '" + owner + "'.");
      return undefined;
    }
    const r = repOfType(p.type);
    if (rep !== undefined && rep !== r) {
      report(
        cx,
        e.pos,
        "property '" + e.name + "' of type '" + typeToString(obj.ty) + "' is not supported: its types in " +
          "the members have different C representations",
      );
      return undefined;
    }
    rep = r;
    if (first === undefined) first = p.type;
    else if (!typeEquals(first, p.type)) uniform = false;
    type = union(type, p.type);
  }
  const only = objs.length === 1 ? objs[0] : undefined;
  return {
    layout: only === undefined ? undefined : layoutOf(only),
    type: type,
    rep: rep === undefined ? "f64" : rep,
    uniform: uniform,
  };
}

// obj.name. tsc keeps the narrowing of `o.p` after calls and after writes through other references
// to the object, which can change the property; the read relies on the sound type instead (see
// Env.sound). It is accepted when tsc's type contains the sound type, or when the caller uses only the
// run-time tag (tagOnly).
function checkMember(cx: Cx, e: Expr & { kind: "Member" }, env: Env, tagOnly: boolean): Checked {
  const obj = checkExpr(cx, e.object, env, false);
  if (failed(obj)) return errorResult();
  if ((obj.rep === "str" || obj.rep === "arr") && e.name === "length") {
    const recvErr = receiverError(obj);
    if (recvErr !== undefined) {
      report(cx, e.pos, recvErr);
      return errorResult();
    }
    const ref = narrowRef(cx, e, env);
    const ty = ref === undefined ? NUMBER : refType(env, ref);
    if (ty.length === 0) {
      report(cx, e.pos, neverMessage("'length'"));
      return errorResult();
    }
    if (!tagOnly && ref !== undefined && !describes(ty, soundType(env, ref))) {
      report(cx, e.pos, untrustedNarrowing("'length'", ty, ref, UNTRUSTED_LENGTH));
      return errorResult();
    }
    const node: TExpr = obj.rep === "str" ? { k: "strlen", e: obj.e } : { k: "arrlen", e: obj.e };
    return { e: node, ty: ty, rep: "f64" };
  }
  const found = propertyOf(cx, obj, e);
  if (found === undefined) return errorResult();
  const ref = narrowRef(cx, e, env);
  const ty = ref === undefined ? found.type : refType(env, ref);
  if (ty.length === 0) {
    report(cx, e.pos, neverMessage("'" + e.name + "'"));
    return errorResult();
  }
  const sound = ref === undefined ? found.type : soundType(env, ref);
  const declRep = found.rep;
  const read: TExpr = { k: "prop", obj: obj.e, layout: found.layout, name: e.name, rep: declRep };
  if (tagOnly) return { e: read, ty: ty, rep: declRep };
  if (!describes(ty, sound)) {
    report(cx, e.pos, untrustedNarrowing("a property", ty, ref, UNTRUSTED_NARROWING));
    return errorResult();
  }
  const rep = repOfType(sound);
  // A tagged property whose sound type has a single representation is read unboxed
  if (declRep === "val" && rep !== "val") return { e: { k: "unbox", rep: rep, e: read }, ty: ty, rep: rep };
  return { e: read, ty: ty, rep: declRep };
}

// tsc's narrowed type of a reference may be used in place of its sound type when it contains every
// value of the sound type. Literal precision matters: a discriminant's literal selects an object's
// member, and a switch whose case values cover a literal type makes the code after it unreachable.
function describes(ty: Type, sound: Type): boolean {
  return assignable(sound, ty);
}

const UNTRUSTED_LENGTH = "tsc keeps the narrowing of 'length' after calls to push, which change it, " +
  "after calls to user-defined functions, and after writes to properties named 'length'";

const UNTRUSTED_NARROWING = "tsc keeps the narrowing where it need not describe the value: a call to a " +
  "user-defined function or a write to a property with the same name may have changed the value, or " +
  "the narrowing was made through an index that need not name this element";

function untrustedNarrowing(what: string, ty: Type, ref: Ref | undefined, reason: string): string {
  const why = ref !== undefined && ref.distrust !== undefined ? ref.distrust : reason;
  return "reading " + what + " narrowed to '" + typeToString(ty) + "' is not supported here (" + why + ")";
}

function checkIdent(cx: Cx, name: string, pos: number, env: Env): Checked {
  const b = lookup(cx, name);
  if (b === undefined) {
    if (name === "undefined") return { e: { k: "undef" }, ty: UNDEFINED, rep: "val" };
    if (name === "NaN" || name === "Infinity") {
      report(cx, pos, "'" + name + "' is not supported yet");
    } else if (name === "console" || name === "Math") {
      report(cx, pos, "'" + name + "' can only be used to call its supported methods");
    } else {
      report(cx, pos, "Cannot find name '" + name + "'.");
    }
    return errorResult();
  }
  if (b.k === "func") {
    report(cx, pos, "functions cannot be used as values (not supported)");
    return errorResult();
  }
  const sym = b.sym;
  if (!sym.ready) {
    report(cx, pos, "Block-scoped variable '" + name + "' used before its declaration.");
    return errorResult();
  }
  if (sym.isTopLevel && cx.func !== undefined) {
    // A const cannot be assigned, so calls cannot change its value; a let would need the narrowing
    // of the top-level code to be discarded at calls, which tsc does not do
    if (!sym.isConst) {
      report(cx, pos, "referencing top-level 'let' variables from functions is not supported yet");
      return errorResult();
    }
    sym.global = true;
    const reads = cx.reads.get(cx.func);
    if (reads === undefined) cx.reads.set(cx.func, [sym]);
    else reads.push(sym);
  }
  const ty = trustedVarType(cx, env, sym, pos);
  if (ty === undefined) return errorResult();
  if (ty.length === 0 && sym.declared.length > 0) {
    report(cx, pos, neverMessage("'" + name + "'"));
    return errorResult();
  }
  const declRep = repOfType(sym.declared);
  const rep = repOfType(ty);
  // A tagged variable whose narrowed type has a single representation is read unboxed
  if (declRep === "val" && rep !== "val" && ty.length > 0) {
    return { e: { k: "unbox", rep: rep, e: { k: "var", sym: sym } }, ty: ty, rep: rep };
  }
  return { e: { k: "var", sym: sym }, ty: ty, rep: declRep };
}

function isBuiltinObject(cx: Cx, e: Expr, name: string): boolean {
  return e.kind === "Ident" && e.name === name && lookup(cx, name) === undefined;
}

function checkCall(cx: Cx, e: Expr & { kind: "Call" }, env: Env): Checked {
  const callee = e.callee;
  if (callee.kind === "Member" && isBuiltinObject(cx, callee.object, "console") && callee.name === "log") {
    const args: TExpr[] = [];
    let i = 0;
    for (const a of e.args) {
      const r = checkExpr(cx, a, env, false);
      if (!isPrimitiveType(r.ty)) {
        report(
          cx,
          a.pos,
          "console.log arguments must be of a primitive type (got '" + typeToString(r.ty) + "')",
        );
      }
      if (i === 0 && e.args.length > 1 && hasMember(r.ty, "str") && !isFormatFree(r.ty)) {
        report(
          cx,
          a.pos,
          "when console.log has several arguments, a string first argument must be a literal without '%' " +
            "(console.log would interpret '%' as a format specifier)",
        );
      }
      args.push(r.e);
      i += 1;
    }
    return { e: { k: "log", args: args }, ty: NEVER, rep: "void" };
  }
  if (
    callee.kind === "Member" && isBuiltinObject(cx, callee.object, "Math") &&
    (callee.name === "floor" || callee.name === "sqrt")
  ) {
    if (e.args.length !== 1) {
      report(cx, e.pos, "Expected 1 arguments, but got " + e.args.length + ".");
      return errorResult();
    }
    const a = e.args[0];
    if (a === undefined) return errorResult();
    const r = checkExpr(cx, a, env, false);
    requireNumber(cx, r, a.pos);
    return { e: { k: "math", fn: callee.name, arg: r.e }, ty: NUMBER, rep: "f64" };
  }
  if (callee.kind === "Member") return checkMethodCall(cx, e, callee, env);
  if (callee.kind !== "Ident") {
    report(
      cx,
      callee.pos,
      "only calls to top-level functions, supported methods, console.log, Math.floor and Math.sqrt are supported",
    );
    return errorResult();
  }
  const b = lookup(cx, callee.name);
  if (b === undefined) {
    report(cx, callee.pos, "Cannot find name '" + callee.name + "'.");
    return errorResult();
  }
  if (b.k !== "func") {
    report(cx, callee.pos, "This expression is not callable.");
    return errorResult();
  }
  const fn = b.fn;
  if (cx.func === undefined) cx.topCalls.push({ callee: fn.name, pos: e.pos, done: cx.topDone });
  else {
    const calls = cx.calls.get(cx.func);
    if (calls === undefined) cx.calls.set(cx.func, [fn.name]);
    else calls.push(fn.name);
  }
  if (e.args.length !== fn.params.length) {
    report(cx, e.pos, "Expected " + fn.params.length + " arguments, but got " + e.args.length + ".");
    return errorResult();
  }
  const args: TExpr[] = [];
  let i = 0;
  for (const a of e.args) {
    const p = fn.params[i];
    const r = checkValue(cx, a, env, p === undefined ? undefined : p.declared);
    if (p !== undefined && !assignable(r.ty, p.declared)) {
      report(
        cx,
        a.pos,
        "Argument of type '" + typeToString(r.ty) + "' is not assignable to parameter of type '" +
          typeToString(p.declared) + "'." + invarianceNote(r.ty, p.declared),
      );
    }
    args.push(p === undefined ? r.e : coerceTo(r, p.declared));
    i += 1;
  }
  invalidateAll(cx, env);
  return {
    e: { k: "call", fn: fn, args: args },
    ty: fn.ret === undefined ? NEVER : fn.ret,
    rep: repOfType(fn.ret),
  };
}

function isPrimitiveType(t: Type): boolean {
  for (const m of t) {
    if (m.k === "arr" || m.k === "obj" || m.k === "unknown") return false;
  }
  return true;
}

// Whether a function with this return type may end without a value (tsc 5.1 and later)
function acceptsUndefined(t: Type): boolean {
  return hasMember(t, "undef") || hasMember(t, "unknown");
}

// Values of type unknown are only stored, passed, returned, inspected with typeof and converted
// with `as`. tsc allows more (comparisons, string conversion, console.log); tsac rejects those.
function rejectUnknown(cx: Cx, t: Type, pos: number, what: string): void {
  if (hasMember(t, "unknown")) {
    report(cx, pos, what + " a value of type 'unknown' is not supported (use typeof or 'as' first)");
  }
}

// Whether console.log leaves a first argument of this type unchanged when other arguments follow:
// every value is a string literal without '%'.
function isFormatFree(t: Type): boolean {
  for (const m of t) {
    if (m.k !== "str" || m.lit === undefined || m.lit.includes("%")) return false;
  }
  return true;
}

function checkMethodCall(
  cx: Cx,
  e: Expr & { kind: "Call" },
  callee: Expr & { kind: "Member" },
  env: Env,
): Checked {
  const obj = checkExpr(cx, callee.object, env, false);
  const recvErr = receiverError(obj);
  if (recvErr !== undefined) {
    report(cx, callee.pos, recvErr);
    return errorResult();
  }
  if (obj.rep === "str" && callee.name === "charCodeAt") {
    if (e.args.length !== 1) {
      report(cx, e.pos, "Expected 1 arguments, but got " + e.args.length + ".");
      return errorResult();
    }
    const a = e.args[0];
    if (a === undefined) return errorResult();
    const r = checkExpr(cx, a, env, false);
    if (!isNumberType(r.ty)) {
      report(
        cx,
        a.pos,
        "Argument of type '" + typeToString(r.ty) + "' is not assignable to parameter of type 'number'.",
      );
    }
    return { e: { k: "charcode", s: obj.e, index: r.e }, ty: NUMBER, rep: "f64" };
  }
  const elem = arrayElem(obj.ty);
  if (elem !== undefined && callee.name === "push") {
    if (e.args.length !== 1) {
      report(cx, e.pos, "push is only supported with exactly one argument (got " + e.args.length + ")");
      return errorResult();
    }
    const a = e.args[0];
    if (a === undefined) return errorResult();
    const r = checkValue(cx, a, env, elem);
    if (!assignable(r.ty, elem)) {
      report(
        cx,
        a.pos,
        "Argument of type '" + typeToString(r.ty) + "' is not assignable to parameter of type '" +
          typeToString(elem) + "'." + invarianceNote(r.ty, elem),
      );
    }
    // tsc keeps the narrowing of `x.length`; only the sound one is discarded
    invalidateProperty(cx, env, "length");
    return {
      e: { k: "push", elem: repOfType(elem), arr: obj.e, value: coerceTo(r, elem) },
      ty: NUMBER,
      rep: "f64",
    };
  }
  report(
    cx,
    callee.pos,
    "method '" + callee.name + "' is not supported on type '" + typeToString(widen(obj.ty)) + "'",
  );
  return errorResult();
}

function toStr(cx: Cx, r: Checked, pos: number): TExpr {
  if (r.rep === "str") return r.e;
  rejectUnknown(cx, r.ty, pos, "converting");
  if (hasMember(r.ty, "arr")) report(cx, pos, "converting an array to a string is not supported");
  if (hasMember(r.ty, "obj")) report(cx, pos, "converting an object to a string is not supported");
  return { k: "tostr", e: r.e };
}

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

// Checks an expression whose value goes to a location of type `expected` (a declaration with a type
// annotation, an assignment, an argument or a return value). An array literal takes its element
// type from the expected type, as tsc's contextual typing does.
function checkValue(cx: Cx, e: Expr, env: Env, expected: Type | undefined): Checked {
  const u = unparen(e);
  if (u.kind === "ArrayLit") return checkArrayLit(cx, u, env, expected);
  if (u.kind === "ObjectLit") return checkObjectLit(cx, u, env, expected);
  if (u.kind === "Binary" && u.op === "??") return checkCoalesce(cx, u, env, expected);
  return checkExpr(cx, e, env, false);
}

function checkArrayLit(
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
  let elem: Type;
  if (ctxElem !== undefined) {
    elem = ctxElem;
  } else if (e.elems.length === 0) {
    report(
      cx,
      e.pos,
      "an empty array literal needs an expected type, such as a type annotation " +
        "(without one, tsc infers an evolving 'any[]' or 'never[]')",
    );
    return errorResult();
  } else {
    // All elements failed to check; their errors are already reported
    if (acc.length === 0) return errorResult();
    // As in tsc, the element type of an array literal is the widened union of the element types
    elem = widen(acc);
  }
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
function checkObjectLit(
  cx: Cx,
  e: Expr & { kind: "ObjectLit" },
  env: Env,
  expected: Type | undefined,
): Checked {
  let ctx: ObjType | undefined = undefined;
  if (expected !== undefined) {
    const objs: ObjType[] = [];
    for (const m of expected) {
      if (m.k === "obj") objs.push(m.obj);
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
  const own: ObjType = { id: cx.nextObjId, name: undefined, props: [], ready: true };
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

function operatorError(cx: Cx, pos: number, op: string, l: Type, r: Type): void {
  report(
    cx,
    pos,
    "Operator '" + op + "' cannot be applied to types '" + typeToString(widen(l)) + "' and '" +
      typeToString(widen(r)) + "'.",
  );
}

function checkExpr(cx: Cx, e: Expr, env: Env, allowVoid: boolean): Checked {
  const r = checkExprInner(cx, e, env);
  if (r.rep === "void" && !allowVoid) {
    report(cx, e.pos, "the result of a void call cannot be used as a value");
    return errorResult();
  }
  return r;
}

function checkExprInner(cx: Cx, e: Expr, env: Env): Checked {
  switch (e.kind) {
    case "Num":
      return { e: { k: "num", v: e.value }, ty: numLit(e.value), rep: "f64" };
    case "Bool":
      return { e: { k: "bool", v: e.value }, ty: boolLit(e.value), rep: "bool" };
    case "Str":
      return { e: { k: "str", v: e.value }, ty: strLit(e.value), rep: "str" };
    case "Ident":
      return checkIdent(cx, e.name, e.pos, env);
    case "Paren":
      return checkExpr(cx, e.expr, env, false);
    case "ArrayLit":
      return checkArrayLit(cx, e, env, undefined);
    case "ObjectLit":
      return checkObjectLit(cx, e, env, undefined);
    case "Unary": {
      if (e.op === "!") return condAsValue(cx, e, env);
      if (e.op === "typeof") {
        // typeof uses only the run-time tag, so any element or property may be read for it
        const r = checkCompared(cx, e.operand, env);
        return { e: { k: "typeof", e: r.e }, ty: TYPEOF_RESULT, rep: "str" };
      }
      const r = checkExpr(cx, e.operand, env, false);
      if (e.op === "+") {
        if (!isNumberType(r.ty)) report(cx, e.pos, "unary '+' is only supported on numbers");
        return { e: r.e, ty: NUMBER, rep: "f64" };
      }
      requireNumber(cx, r, e.pos);
      const operand = unparen(e.operand);
      const ty = operand.kind === "Num" ? numLit(-operand.value) : NUMBER;
      return { e: { k: "neg", e: r.e }, ty: ty, rep: "f64" };
    }
    case "Update": {
      const tgt = checkTarget(cx, e.target, env);
      if (tgt === undefined) return errorResult();
      if (!isNumberType(tgt.current)) {
        report(cx, e.pos, "An arithmetic operand must be of type 'number'.");
      } else if (repOfType(tgt.declared) !== "f64" || !assignable(NUMBER, tgt.declared)) {
        // tsc accepts ++ on a literal type such as 0 | 1, whose result need not be one of the literals
        const what = tgt.sym === undefined ? "properties" : "variables";
        report(cx, e.pos, e.op + " is only supported on " + what + " declared as 'number'");
      }
      afterAssign(cx, env, tgt, assignmentReduced(tgt.declared, NUMBER));
      return { e: { k: "update", target: tgt.lv, op: e.op, prefix: e.prefix }, ty: NUMBER, rep: "f64" };
    }
    case "Binary": {
      const op = e.op;
      if (op === "&&" || op === "||" || op === "===" || op === "!==") return condAsValue(cx, e, env);
      if (op === "??") return checkCoalesce(cx, e, env, undefined);
      const l = checkExpr(cx, e.left, env, false);
      const r = checkExpr(cx, e.right, env, false);
      if (op === "<" || op === "<=" || op === ">" || op === ">=") {
        const bothStr = l.rep === "str" && r.rep === "str";
        if (l.rep === "arr" || r.rep === "arr") {
          report(cx, e.pos, "relational comparison of arrays is not supported");
        } else if (!bothStr && (!isNumberType(l.ty) || !isNumberType(r.ty))) {
          operatorError(cx, e.pos, op, l.ty, r.ty);
        }
        const rep = bothStr ? "str" : "f64";
        return { e: { k: "cmp", op: op, l: l.e, r: r.e, rep: rep }, ty: BOOLEAN, rep: "bool" };
      }
      if (op === "+" && (l.rep === "str" || r.rep === "str")) {
        // A string on either side makes `+` a concatenation; the other operand is converted with ToString
        return {
          e: { k: "concat", l: toStr(cx, l, e.left.pos), r: toStr(cx, r, e.right.pos) },
          ty: STRING,
          rep: "str",
        };
      }
      if (!isNumberType(l.ty) || !isNumberType(r.ty)) operatorError(cx, e.pos, op, l.ty, r.ty);
      return { e: { k: "arith", op: op, l: l.e, r: r.e }, ty: NUMBER, rep: "f64" };
    }
    case "Assign": {
      const tgt = checkTarget(cx, e.target, env);
      if (tgt === undefined) {
        checkExpr(cx, e.value, env, false);
        return errorResult();
      }
      if (e.op === "=") {
        const v = checkValue(cx, e.value, env, tgt.declared);
        if (!assignable(v.ty, tgt.declared)) {
          report(
            cx,
            e.value.pos,
            "Type '" + typeToString(v.ty) + "' is not assignable to type '" + typeToString(tgt.declared) +
              "'." + invarianceNote(v.ty, tgt.declared),
          );
        }
        afterAssign(cx, env, tgt, assignmentReduced(tgt.declared, v.ty));
        return {
          e: { k: "assign", target: tgt.lv, value: coerceTo(v, tgt.declared) },
          ty: v.ty,
          rep: repOfType(tgt.declared),
        };
      }
      if (repOfType(tgt.declared) === "val") {
        const what = tgt.sym === undefined ? "a property" : "a variable";
        report(cx, e.pos, "compound assignment to " + what + " of a union type is not supported");
        checkExpr(cx, e.value, env, false);
        return errorResult();
      }
      // tsc accepts compound assignments to literal types such as 0 | 1, whose results need not be one
      // of the literals
      const result = e.op === "+=" && repOfType(tgt.declared) === "str" ? STRING : NUMBER;
      if (isNumberType(tgt.current) || result === STRING) {
        if (!assignable(result, tgt.declared)) {
          const what = tgt.sym === undefined ? "a property" : "a variable";
          report(
            cx,
            e.pos,
            "compound assignment to " + what + " of type '" + typeToString(tgt.declared) + "' is not " +
              "supported (the result need not be one of its literal types)",
          );
        }
      }
      if (result === STRING) {
        const v = checkExpr(cx, e.value, env, false);
        afterAssign(cx, env, tgt, assignmentReduced(tgt.declared, STRING));
        return {
          e: { k: "append", target: tgt.lv, value: toStr(cx, v, e.value.pos) },
          ty: STRING,
          rep: "str",
        };
      }
      if (!isNumberType(tgt.current)) {
        report(
          cx,
          e.pos,
          "Operator '" + e.op + "' cannot be applied to type '" + typeToString(tgt.declared) + "'.",
        );
      }
      const v = checkExpr(cx, e.value, env, false);
      requireNumber(cx, v, e.value.pos);
      afterAssign(cx, env, tgt, assignmentReduced(tgt.declared, NUMBER));
      const aop = e.op === "+=" ? "+" : e.op === "-=" ? "-" : e.op === "*=" ? "*" : e.op === "/=" ? "/" : "%";
      return { e: { k: "compound", target: tgt.lv, op: aop, value: v.e }, ty: NUMBER, rep: "f64" };
    }
    case "Call":
      return checkCall(cx, e, env);
    case "Member":
      return checkMember(cx, e, env, false);
    case "Index":
      return checkIndex(cx, e, env, false);
    case "As": {
      const target = resolveType(cx, e.type);
      // As in tsc, the operand of a type assertion has the target as its contextual type
      return checkCast(cx, checkValue(cx, e.expr, env, target), target, e.pos);
    }
  }
}

// a[i] reads an element of type T | undefined (noUncheckedIndexedAccess), or the narrowed type of
// the element reference. tsc keeps the narrowing of an element after a push, which can add the
// element: a narrowed type is trusted only when the element exists (the type excludes undefined;
// elements are never removed or replaced) or when it covers every element type. tagOnly: the caller
// uses only the run-time tag of the value, so the narrowed type need not be trusted.
function checkIndex(cx: Cx, e: Expr & { kind: "Index" }, env: Env, tagOnly: boolean): Checked {
  const obj = checkExpr(cx, e.object, env, false);
  const index = checkExpr(cx, e.index, env, false);
  if (failed(obj) || failed(index)) return errorResult();
  const recvErr = receiverError(obj);
  if (recvErr !== undefined) {
    report(cx, e.pos, recvErr);
    return errorResult();
  }
  if (obj.rep === "str") {
    report(cx, e.pos, "element access on strings is not supported yet");
    return errorResult();
  }
  const elem = onlyArrayElem(obj.ty);
  if (obj.rep !== "arr" || elem === undefined) {
    const what = obj.rep === "arr" ? "a union of array types" : "type '" + typeToString(widen(obj.ty)) + "'";
    report(cx, e.pos, "element access on " + what + " is not supported");
    return errorResult();
  }
  if (!isNumberType(index.ty)) {
    report(cx, e.index.pos, "an index must be of type 'number' (got '" + typeToString(index.ty) + "')");
    return errorResult();
  }
  const ref = narrowRef(cx, e, env);
  const ty = ref === undefined ? union(elem, UNDEFINED) : refType(env, ref);
  if (ty.length === 0) {
    report(cx, e.pos, neverMessage("the element"));
    return errorResult();
  }
  const elemRep = repOfType(elem);
  const sound = ref === undefined ? ty : soundType(env, ref);
  // unknown absorbs undefined, so an element of type unknown may also not exist. A push can add the
  // element with any value of the element type, which the sound narrowing does not follow.
  if (hasMember(sound, "undef") || hasMember(sound, "unknown")) {
    if (!tagOnly && !describes(ty, union(elem, UNDEFINED))) {
      const reason = hasMember(ty, "undef") || hasMember(ty, "unknown")
        ? "tsc keeps this type even after the element is added, so it does not describe the value"
        : UNTRUSTED_NARROWING;
      report(cx, e.pos, untrustedNarrowing("an element", ty, ref, reason));
      return errorResult();
    }
    return {
      e: { k: "index", elem: elemRep, arr: obj.e, index: index.e, checked: false },
      ty: ty,
      rep: "val",
    };
  }
  const read: TExpr = { k: "index", elem: elemRep, arr: obj.e, index: index.e, checked: true };
  if (!tagOnly && !describes(ty, sound)) {
    report(cx, e.pos, untrustedNarrowing("an element", ty, ref, UNTRUSTED_NARROWING));
    return errorResult();
  }
  const rep = repOfType(sound);
  if (elemRep === "val" && rep !== "val") return { e: { k: "unbox", rep: rep, e: read }, ty: ty, rep: rep };
  return { e: read, ty: ty, rep: elemRep };
}

function condAsValue(cx: Cx, e: Expr, env: Env): Checked {
  const c = condValue(cx, e, env);
  return { e: c.e, ty: c.ty, rep: c.rep };
}

// Checks an expression as a condition and continues with the join of both outcomes
function condValue(cx: Cx, e: Expr, env: Env): CondResult {
  const c = checkCond(cx, e, env);
  assignEnv(env, joinEnvs([c.t, c.f]));
  return c;
}

// Operand of `typeof x === "name"` or `"name" === typeof x` as tsc recognizes it for narrowing
// (parentheses are allowed around both sides)
function typeofComparison(e: Expr & { kind: "Binary" }): { operand: Expr; name: string } | undefined {
  const l = unparen(e.left);
  const r = unparen(e.right);
  if (l.kind === "Unary" && l.op === "typeof" && r.kind === "Str") {
    return { operand: l.operand, name: r.value };
  }
  if (r.kind === "Unary" && r.op === "typeof" && l.kind === "Str") {
    return { operand: r.operand, name: l.value };
  }
  return undefined;
}

// An operand of ===, !== or typeof: these use only the run-time tag and payload of a tagged value,
// so any element or property may be read for them
function checkCompared(cx: Cx, e: Expr, env: Env): Checked {
  const u = unparen(e);
  if (u.kind === "Index") return checkIndex(cx, u, env, true);
  if (u.kind === "Member") return checkMember(cx, u, env, true);
  return checkExpr(cx, e, env, false);
}

// A type that contains the value of an operand of `===`, which is read for its tag only
// (checkCompared): the sound type of a reference (see soundNarrow)
function operandSound(cx: Cx, e: Expr, env: Env, r: Checked): Type {
  const ref = narrowRef(cx, e, env);
  return ref === undefined ? r.ty : soundType(env, ref);
}

function checkEquality(cx: Cx, e: Expr & { kind: "Binary" }, env: Env): CondResult {
  const l = checkCompared(cx, e.left, env);
  const leftSoundType = operandSound(cx, e.left, env, l);
  const mark = cx.invalidations;
  const r = checkCompared(cx, e.right, env);
  const rightSoundType = operandSound(cx, e.right, env, r);
  // The left operand is read before the right one is evaluated: if that evaluation can change a
  // property, the comparison need not describe the property's value afterwards
  const leftSound = cx.invalidations === mark;
  const tc = typeofComparison(e);
  if (tc !== undefined) return checkTypeofEquality(cx, e, env, l, r, tc.operand, tc.name);
  rejectUnknown(cx, l.ty, e.left.pos, "comparing");
  rejectUnknown(cx, r.ty, e.right.pos, "comparing");
  if (!equalityComparable(l.ty, r.ty)) {
    report(
      cx,
      e.pos,
      "This comparison appears to be unintentional because the types '" + typeToString(l.ty) + "' and '" +
        typeToString(r.ty) + "' have no overlap.",
    );
  } else if (hasMember(l.ty, "arr") && hasMember(r.ty, "arr")) {
    report(cx, e.pos, "comparing arrays is not supported");
  }
  const isEq = e.op === "===";
  const t = cloneEnv(env);
  const f = cloneEnv(env);
  let n = NO_NARROWING;
  const lr = narrowRef(cx, e.left, env);
  if (lr !== undefined && !assignsTo(e.right, lr.sym.name)) {
    const sound = rightSoundType;
    narrowIn(t, lr, { k: "eq", value: r.ty, isEq: isEq, sound: sound }, leftSound);
    narrowIn(f, lr, { k: "eq", value: r.ty, isEq: !isEq, sound: sound }, leftSound);
    n = refNarrowing(lr, { k: "eq", value: r.ty, isEq: isEq, sound: sound });
  }
  const rr = narrowRef(cx, e.right, env);
  if (rr !== undefined) {
    const sound = leftSoundType;
    narrowIn(t, rr, { k: "eq", value: l.ty, isEq: isEq, sound: sound }, true);
    narrowIn(f, rr, { k: "eq", value: l.ty, isEq: !isEq, sound: sound }, true);
    n = bothNarrowing(n, refNarrowing(rr, { k: "eq", value: l.ty, isEq: isEq, sound: sound }));
  }
  return { e: equalityExpr(isEq ? "===" : "!==", l, r), ty: BOOLEAN, rep: "bool", t: t, f: f, n: n };
}

function checkTypeofEquality(
  cx: Cx,
  e: Expr & { kind: "Binary" },
  env: Env,
  l: Checked,
  r: Checked,
  operand: Expr,
  name: string,
): CondResult {
  if (!equalityComparable(l.ty, r.ty)) {
    report(
      cx,
      e.pos,
      "This comparison appears to be unintentional because the types '" + typeToString(l.ty) + "' and '" +
        typeToString(r.ty) + "' have no overlap.",
    );
  }
  const isEq = e.op === "===";
  const t = cloneEnv(env);
  const f = cloneEnv(env);
  let n = NO_NARROWING;
  const ref = narrowRef(cx, operand, env);
  if (ref !== undefined && hasMember(ref.declared, "unknown") && typeofImplied(name) === undefined) {
    report(
      cx,
      e.pos,
      "narrowing a value of type 'unknown' by typeof '" + name + "' is not supported " +
        "(tsc narrows it to a type tsac cannot represent)",
    );
  } else if (ref !== undefined) {
    narrowIn(t, ref, { k: "typeof", name: name, isEq: isEq }, true);
    narrowIn(f, ref, { k: "typeof", name: name, isEq: !isEq }, true);
    n = refNarrowing(ref, { k: "typeof", name: name, isEq: isEq });
  }
  // The typeof expression is the left or the right operand; the other one is the string literal
  const target = l.e.k === "typeof" ? l.e.e : r.e.k === "typeof" ? r.e.e : l.e;
  const test: TExpr = { k: "typeis", e: target, name: name };
  return { e: isEq ? test : { k: "not", e: test }, ty: BOOLEAN, rep: "bool", t: t, f: f, n: n };
}

// Tags of TsValue (runtime/tsac.h) for the members of a type
function memberTag(m: Member): number {
  if (m.k === "undef") return 0;
  if (m.k === "num") return 1;
  if (m.k === "bool") return 2;
  if (m.k === "str") return 3;
  if (m.k === "arr") return 4;
  return 5;
}

// Whether a value of member m always belongs to type t
function covered(m: Member, t: Type): boolean {
  for (const x of t) {
    if (x.k === "unknown") return true;
    if (m.k === "arr" || x.k === "arr") {
      if (m.k === "arr" && x.k === "arr" && typeEquals(m.elem, x.elem)) return true;
    } else if (m.k === x.k) {
      return true;
    }
  }
  return false;
}

// `e as target`. tsc accepts the assertion when the types overlap (TS2352 otherwise). tsac converts
// the representation, and checks at run time that the value belongs to the target type when the
// source type has members outside of it; a failed check throws a TypeError. This check is the one
// place where tsac's behavior differs from JavaScript, where `as` has no effect.
function checkCast(cx: Cx, r: Checked, target: Type, pos: number): Checked {
  // As in tsc, the expression has the target type even when the assertion is rejected, so that
  // later uses are checked against it; the placeholder expression is never emitted
  const rejected: Checked = { e: { k: "num", v: 0 }, ty: target, rep: repOfType(target) };
  if (failed(r)) return rejected;
  if (mentionsObject(r.ty) || mentionsObject(target)) {
    report(cx, pos, "'as' with object types is not supported yet");
    return rejected;
  }
  const source = widen(r.ty);
  let overlap = hasMember(source, "unknown") || hasMember(target, "unknown");
  let uncovered = false;
  let uncoveredArray = false;
  for (const m of source) {
    if (covered(m, target)) overlap = true;
    else {
      uncovered = true;
      if (m.k === "arr" || m.k === "unknown") uncoveredArray = true;
    }
  }
  if (!overlap) {
    if (hasMember(source, "arr") && hasMember(target, "arr")) {
      report(cx, pos, "conversion between different array types is not supported");
    } else {
      report(
        cx,
        pos,
        "Conversion of type '" + typeToString(source) + "' to type '" + typeToString(target) +
          "' may be a mistake because neither type sufficiently overlaps with the other.",
      );
    }
    return rejected;
  }
  if (needsLiteralCheck(r.ty, target)) {
    report(
      cx,
      pos,
      "'as' from type '" + typeToString(r.ty) + "' to type '" + typeToString(target) + "' is not supported " +
        "(the run-time check of 'as' tests the kind of the value, not whether it is one of the literal types)",
    );
    return rejected;
  }
  let e = r.e;
  if (uncovered) {
    const tags: number[] = [];
    let arrType: string | undefined = undefined;
    let arrays = 0;
    for (const m of target) {
      const tag = memberTag(m);
      if (!tags.includes(tag)) tags.push(tag);
      if (m.k === "arr") {
        arrays += 1;
        arrType = typeToString(m.elem);
      }
    }
    if (!uncoveredArray) arrType = undefined;
    if (uncoveredArray && arrays > 1) {
      report(cx, pos, "'as' to a union of several array types is not supported");
      return rejected;
    }
    e = { k: "cast", e: e, tags: tags, arrType: arrType, target: typeToString(target) };
  }
  return {
    e: coerce({ e: e, ty: target, rep: r.rep }, repOfType(target)),
    ty: target,
    rep: repOfType(target),
  };
}

// Whether a value of type source can be a number, string or boolean that is not in target while target
// has members of the same kind. The run-time check of `as` compares only the kind (the tag of TsValue),
// so the result would have a literal type that does not contain the value.
function needsLiteralCheck(source: Type, target: Type): boolean {
  for (const m of source) {
    if (m.k === "unknown") {
      if (partialKind(target, NUMBER) || partialKind(target, STRING) || partialKind(target, BOOLEAN)) {
        return true;
      }
    } else if (m.k === "num" || m.k === "str" || m.k === "bool") {
      if (hasMember(target, m.k) && !assignable([m], target)) return true;
    }
  }
  return false;
}

// Whether t has members of the kind of `all` but does not contain every value of that kind
function partialKind(t: Type, all: Type): boolean {
  const first = all[0];
  return first !== undefined && hasMember(t, first.k) && !assignable(all, t);
}

function mentionsObject(t: Type): boolean {
  for (const m of t) {
    if (m.k === "obj") return true;
    if (m.k === "arr" && mentionsObject(m.elem)) return true;
  }
  return false;
}

function equalityExpr(op: CmpOp, l: Checked, r: Checked): TExpr {
  let test: TExpr;
  if (r.e.k === "undef") test = { k: "isundef", e: l.e };
  else if (l.e.k === "undef") test = { k: "isundef", e: r.e };
  else if (l.rep === r.rep) return { k: "cmp", op: op, l: l.e, r: r.e, rep: l.rep };
  else return { k: "cmp", op: op, l: coerce(l, "val"), r: coerce(r, "val"), rep: "val" };
  return op === "===" ? test : { k: "not", e: test };
}

// Error tsc reports for `??` from the syntax of the left operand alone: TS2869 when the left
// operand can never be nullish, TS2871 when it is always nullish (getSyntacticNullishnessSemantics)
function nullishSyntaxError(e: Expr): string | undefined {
  let u = e;
  while (u.kind === "Paren" || u.kind === "As") u = u.expr;
  switch (u.kind) {
    case "Call":
    case "Member":
    case "Index":
      return undefined;
    case "Ident":
      return u.name === "undefined" ? "This expression is always nullish." : undefined;
    case "Binary":
      if (u.op === "??" || u.op === "||" || u.op === "&&") return undefined;
      break;
    case "Assign":
      // The value of an assignment is its right operand
      if (u.op === "=") return nullishSyntaxError(u.value);
      break;
  }
  return "Right operand of ?? is unreachable because the left operand is never nullish.";
}

interface CoalesceParts {
  l: Checked;
  // Environment after the left operand when it is not undefined
  nonNull: Env;
  // Environment after the left operand when it is undefined (the right operand is evaluated in it)
  nullish: Env;
}

// Left operand of `l ?? r`. tsc narrows the left operand to undefined while checking the right
// operand, and to its other members on the path that skips the right operand.
function coalesceLeft(cx: Cx, e: Expr & { kind: "Binary" }, env: Env): CoalesceParts {
  const err = nullishSyntaxError(e.left);
  if (err !== undefined) report(cx, e.left.pos, err);
  const l = checkExpr(cx, e.left, env, false);
  rejectUnknown(cx, l.ty, e.left.pos, "'??' on");
  const nonNull = cloneEnv(env);
  const nullish = cloneEnv(env);
  const ref = narrowRef(cx, e.left, env);
  if (ref !== undefined) {
    narrowIn(nonNull, ref, { k: "eq", value: UNDEFINED, isEq: false, sound: UNDEFINED }, true);
    narrowIn(nullish, ref, { k: "eq", value: UNDEFINED, isEq: true, sound: UNDEFINED }, true);
  }
  return { l: l, nonNull: nonNull, nullish: nullish };
}

function coalesceResult(l: Checked, r: Checked): Checked {
  if (!hasMember(l.ty, "undef")) return l;
  const ty = union(removeUndefined(l.ty), r.ty);
  const rep = repOfType(ty);
  return { e: { k: "coalesce", l: l.e, r: coerce(r, rep), rep: rep }, ty: ty, rep: rep };
}

function checkCoalesce(cx: Cx, e: Expr & { kind: "Binary" }, env: Env, expected: Type | undefined): Checked {
  const p = coalesceLeft(cx, e, env);
  // As in tsc, the contextual type of the right operand is that of the whole expression or else the
  // type of the left operand
  const ctx = expected === undefined ? removeUndefined(p.l.ty) : expected;
  const r = checkValue(cx, e.right, p.nullish, ctx);
  assignEnv(env, joinEnvs([p.nonNull, p.nullish]));
  return coalesceResult(p.l, r);
}

// `l ?? r` as a condition: the right operand is checked as a condition, and the path that skips it
// reaches both branches without narrowing. tsc does not inline `??` through aliases.
function checkCoalesceCond(cx: Cx, e: Expr & { kind: "Binary" }, env: Env): CondResult {
  const p = coalesceLeft(cx, e, env);
  const b = checkCond(cx, e.right, p.nullish);
  const r = coalesceResult(p.l, { e: b.e, ty: b.ty, rep: b.rep });
  return {
    e: r.e,
    ty: r.ty,
    rep: r.rep,
    t: joinEnvs([p.nonNull, b.t]),
    f: joinEnvs([p.nonNull, b.f]),
    n: NO_NARROWING,
  };
}

// `x = value` as a condition: the references in the value are narrowed as in a condition, then x is
// narrowed by truthiness (tsc's narrowType for an assignment expression)
function checkAssignCond(cx: Cx, e: Expr & { kind: "Assign" }, env: Env): CondResult {
  const sym = writableVar(cx, e.target);
  const c = checkCond(cx, e.value, env);
  if (sym === undefined) return { e: { k: "num", v: 0 }, ty: NEVER, rep: "f64", t: c.t, f: c.f, n: c.n };
  if (!assignable(c.ty, sym.declared)) {
    report(
      cx,
      e.value.pos,
      "Type '" + typeToString(c.ty) + "' is not assignable to type '" + typeToString(sym.declared) + "'.",
    );
  }
  const reduced = assignmentReduced(sym.declared, c.ty);
  setVar(c.t, sym, narrowByTruthiness(reduced, true));
  setVar(c.f, sym, narrowByTruthiness(reduced, false));
  return {
    e: {
      k: "assign",
      target: { k: "var", sym: sym },
      value: coerceTo({ e: c.e, ty: c.ty, rep: c.rep }, sym.declared),
    },
    ty: c.ty,
    rep: repOfType(sym.declared),
    t: c.t,
    f: c.f,
    n: c.n,
  };
}

function checkCond(cx: Cx, e: Expr, env: Env): CondResult {
  if (e.kind === "Paren") return checkCond(cx, e.expr, env);
  if (e.kind === "Bool") {
    return {
      e: { k: "bool", v: e.value },
      ty: boolLit(e.value),
      rep: "bool",
      t: e.value ? cloneEnv(env) : deadEnv(),
      f: e.value ? deadEnv() : cloneEnv(env),
      n: NO_NARROWING,
    };
  }
  if (e.kind === "Unary" && e.op === "!") {
    const c = checkCond(cx, e.operand, env);
    requireBoolean(cx, c.ty, e.operand.pos);
    return {
      e: { k: "not", e: c.e },
      ty: notType(c.ty),
      rep: "bool",
      t: c.f,
      f: c.t,
      n: { k: "not", n: c.n },
    };
  }
  if (e.kind === "Binary" && e.op === "&&") {
    const a = checkCond(cx, e.left, env);
    requireBoolean(cx, a.ty, e.left.pos);
    const b = checkCond(cx, e.right, a.t);
    requireBoolean(cx, b.ty, e.right.pos);
    const ty = canBeTruthy(a.ty) ? union(falsyPart(a.ty), b.ty) : a.ty;
    return {
      e: { k: "and", l: a.e, r: b.e },
      ty: ty,
      rep: "bool",
      t: b.t,
      f: joinEnvs([a.f, b.f]),
      n: { k: "and", l: a.n, r: b.n },
    };
  }
  if (e.kind === "Binary" && e.op === "||") {
    const a = checkCond(cx, e.left, env);
    requireBoolean(cx, a.ty, e.left.pos);
    const b = checkCond(cx, e.right, a.f);
    requireBoolean(cx, b.ty, e.right.pos);
    const ty = canBeFalsy(a.ty) ? union(truthyPart(a.ty), b.ty) : a.ty;
    return {
      e: { k: "or", l: a.e, r: b.e },
      ty: ty,
      rep: "bool",
      t: joinEnvs([a.t, b.t]),
      f: b.f,
      n: { k: "or", l: a.n, r: b.n },
    };
  }
  if (e.kind === "Binary" && (e.op === "===" || e.op === "!==")) return checkEquality(cx, e, env);
  if (e.kind === "Binary" && e.op === "??") return checkCoalesceCond(cx, e, env);
  if (
    e.kind === "Assign" && e.op === "=" && e.target.kind === "Ident" && unparen(e.value).kind !== "ArrayLit"
  ) {
    return checkAssignCond(cx, e, env);
  }
  const r = checkExpr(cx, e, env, false);
  let t = cloneEnv(env);
  let f = cloneEnv(env);
  let n = NO_NARROWING;
  const ref = narrowRef(cx, e, env);
  if (ref !== undefined) {
    narrowIn(t, ref, { k: "truthy", truthy: true }, true);
    narrowIn(f, ref, { k: "truthy", truthy: false }, true);
    n = refNarrowing(ref, { k: "truthy", truthy: true });
  }
  const u = unparen(e);
  const alias = u.kind === "Ident" && ref !== undefined ? ref.sym.alias : undefined;
  if (alias !== undefined) {
    const inlined: Narrowing = { k: "alias", n: alias };
    t = applyNarrowing(inlined, t, true, 0);
    f = applyNarrowing(inlined, f, false, 0);
    n = bothNarrowing(n, inlined);
  }
  return { e: r.e, ty: r.ty, rep: r.rep, t: t, f: f, n: n };
}

// ---- Statements ----

function withScope(cx: Cx): Scope {
  const s: Scope = { names: new Map(), parent: cx.scope };
  cx.scope = s;
  return s;
}

function popScope(cx: Cx, s: Scope): void {
  if (s.parent !== undefined) cx.scope = s.parent;
}

function checkBlock(cx: Cx, stmts: Stmt[], env: Env, out: TStmt[]): Env {
  const s = withScope(cx);
  predeclare(cx, s, stmts, false);
  let cur = env;
  for (const st of stmts) cur = checkStmt(cx, st, cur, out);
  popScope(cx, s);
  return cur;
}

function checkBody(cx: Cx, s: Stmt, env: Env, out: TStmt[]): Env {
  if (s.kind === "Block") return checkBlock(cx, s.body, env, out);
  return checkStmt(cx, s, env, out);
}

function checkVarDecl(cx: Cx, s: VarDecl, env: Env, out: TStmt[]): Env {
  const b = cx.scope.names.get(s.name);
  const annotated = s.type === undefined ? undefined : resolveType(cx, s.type);
  let init: Checked;
  let alias: Narrowing | undefined = undefined;
  const init0 = unparen(s.init);
  // tsc does not inline `??` through aliases, and its right operand needs a contextual type
  if (s.decl === "const" && annotated === undefined && !(init0.kind === "Binary" && init0.op === "??")) {
    const c = condValue(cx, s.init, env);
    init = { e: c.e, ty: c.ty, rep: c.rep };
    if (c.n.k !== "none") alias = c.n;
  } else {
    init = checkValue(cx, s.init, env, annotated);
  }
  if (b === undefined || b.k !== "var") return env;
  const sym = b.sym;
  sym.alias = alias;
  const lit = init.ty[0];
  sym.keyName = s.decl === "const" && init.ty.length === 1 && lit !== undefined && lit.k === "num" &&
      lit.lit !== undefined
    ? numberToString(lit.lit)
    : undefined;
  sym.keyTrusted = sym.keyName !== undefined && isNumericLiteral(init0);
  let declared: Type;
  if (annotated !== undefined) {
    declared = annotated;
    if (!assignable(init.ty, declared)) {
      report(
        cx,
        s.init.pos,
        "Type '" + typeToString(init.ty) + "' is not assignable to type '" + typeToString(declared) + "'." +
          invarianceNote(init.ty, declared),
      );
    }
  } else {
    declared = s.decl === "const" ? init.ty : widen(init.ty);
    if (s.decl === "let" && unparen(s.init).kind === "Ident" && typeEquals(init.ty, UNDEFINED)) {
      report(
        cx,
        s.init.pos,
        "a 'let' variable initialized with undefined needs a type annotation (tsc gives it an evolving type)",
      );
    }
  }
  sym.declared = declared;
  sym.ready = true;
  const order = cx.topOrder.get(sym.id);
  if (order !== undefined) cx.topDone = order + 1;
  setVar(env, sym, assignmentReduced(declared, init.ty));
  out.push({ k: "decl", sym: sym, init: coerceTo(init, declared) });
  return env;
}

// A numeric literal, possibly negated. Its literal type is its value; a literal type obtained from a
// narrowed reference (such as `a.length`, which tsc does not update after push) need not be.
function isNumericLiteral(e: Expr): boolean {
  const u = unparen(e);
  if (u.kind === "Num") return true;
  return u.kind === "Unary" && u.op === "-" && unparen(u.operand).kind === "Num";
}

interface LoopPass {
  cond: TExpr | undefined;
  body: TStmt[];
  update: TExpr | undefined;
  back: Env;
  exit: Env;
  breaks: Env[];
}

// One pass over a loop. `bind` is the variable of a for-of loop: the loop can end before any
// iteration, and every iteration assigns the next element to the variable.
function loopPass(
  cx: Cx,
  head: Env,
  cond: Expr | undefined,
  body: Stmt,
  update: Expr | undefined,
  bind: VarSym | undefined,
): LoopPass {
  const env = cloneEnv(head);
  let condE: TExpr | undefined = undefined;
  let t = env;
  let exit = deadEnv();
  if (bind !== undefined) {
    exit = cloneEnv(env);
    setVar(env, bind, bind.declared);
  }
  if (cond !== undefined) {
    const c = checkCond(cx, cond, env);
    requireBoolean(cx, c.ty, cond.pos);
    condE = c.e;
    t = c.t;
    exit = c.f;
  }
  const ctx: LoopCtx = { breaks: [], conts: [], isSwitch: false };
  cx.loops.push(ctx);
  const bodyOut: TStmt[] = [];
  const end = checkBody(cx, body, t, bodyOut);
  cx.loops.pop();
  const back = joinEnvs([end].concat(ctx.conts));
  let updateE: TExpr | undefined = undefined;
  if (update !== undefined) updateE = checkExpr(cx, update, back, true).e;
  return { cond: condE, body: bodyOut, update: updateE, back: back, exit: exit, breaks: ctx.breaks };
}

function checkLoop(
  cx: Cx,
  entry: Env,
  cond: Expr | undefined,
  body: Stmt,
  update: Expr | undefined,
  bind: VarSym | undefined,
): { pass: LoopPass; after: Env } {
  let head = cloneEnv(entry);
  let iter = 0;
  while (iter < 100) {
    cx.dry += 1;
    const p = loopPass(cx, head, cond, body, update, bind);
    cx.dry -= 1;
    const next = joinEnvs([entry, p.back]);
    if (envEquals(next, head)) break;
    head = next;
    iter += 1;
  }
  const pass = loopPass(cx, head, cond, body, update, bind);
  return { pass: pass, after: joinEnvs([pass.exit].concat(pass.breaks)) };
}

function checkStmt(cx: Cx, s: Stmt, env: Env, out: TStmt[]): Env {
  switch (s.kind) {
    case "VarDecl":
      return checkVarDecl(cx, s, env, out);
    case "FuncDecl":
      // Bodies are checked after all top-level statements
      return env;
    case "TypeDecl":
      // Resolved before the statements are checked (declareTypes)
      return env;
    case "ExprStmt": {
      const r = checkExpr(cx, s.expr, env, true);
      out.push({ k: "expr", e: r.e });
      return env;
    }
    case "If": {
      const c = checkCond(cx, s.cond, env);
      requireBoolean(cx, c.ty, s.cond.pos);
      const thenOut: TStmt[] = [];
      const envT = checkBody(cx, s.then, c.t, thenOut);
      const elseOut: TStmt[] = [];
      let envF = c.f;
      if (s.else !== undefined) envF = checkBody(cx, s.else, c.f, elseOut);
      out.push({ k: "if", cond: c.e, then: thenOut, els: elseOut });
      return joinEnvs([envT, envF]);
    }
    case "While": {
      const l = checkLoop(cx, env, s.cond, s.body, undefined, undefined);
      const cond = l.pass.cond;
      out.push({ k: "while", cond: cond === undefined ? { k: "bool", v: true } : cond, body: l.pass.body });
      return l.after;
    }
    case "For": {
      const scope = withScope(cx);
      const initOut: TStmt[] = [];
      let cur = env;
      const init = s.init;
      if (init !== undefined) {
        if (init.kind === "VarDecl") {
          predeclare(cx, scope, [init], false);
          cur = checkVarDecl(cx, init, cur, initOut);
        } else {
          initOut.push({ k: "expr", e: checkExpr(cx, init, cur, true).e });
        }
      }
      const l = checkLoop(cx, cur, s.cond, s.body, s.update, undefined);
      popScope(cx, scope);
      out.push({ k: "for", init: initOut, cond: l.pass.cond, update: l.pass.update, body: l.pass.body });
      return l.after;
    }
    case "ForOf":
      return checkForOf(cx, s, env, out);
    case "Return": {
      let value: TExpr | undefined = undefined;
      if (cx.ret === undefined) {
        if (s.value !== undefined) {
          const r = checkExpr(cx, s.value, env, false);
          report(cx, s.value.pos, "Type '" + typeToString(r.ty) + "' is not assignable to type 'void'.");
        }
      } else if (s.value === undefined) {
        if (acceptsUndefined(cx.ret)) {
          value = { k: "undef" };
        } else {
          report(
            cx,
            s.pos,
            "A function whose declared type is '" + typeToString(cx.ret) + "' must return a value.",
          );
        }
      } else {
        const r = checkValue(cx, s.value, env, cx.ret);
        if (!assignable(r.ty, cx.ret)) {
          report(
            cx,
            s.value.pos,
            "Type '" + typeToString(r.ty) + "' is not assignable to type '" + typeToString(cx.ret) + "'." +
              invarianceNote(r.ty, cx.ret),
          );
        }
        value = coerceTo(r, cx.ret);
      }
      out.push({ k: "return", e: value });
      return deadEnv();
    }
    case "Break":
    case "Continue": {
      // break leaves the innermost loop or switch, continue the innermost loop (the parser checks that
      // there is one)
      for (let i = cx.loops.length - 1; i >= 0; i--) {
        const ctx = cx.loops[i];
        if (ctx === undefined) break;
        if (s.kind === "Break") {
          ctx.breaks.push(cloneEnv(env));
          break;
        }
        if (!ctx.isSwitch) {
          ctx.conts.push(cloneEnv(env));
          break;
        }
      }
      out.push(s.kind === "Break" ? { k: "break" } : { k: "continue" });
      return deadEnv();
    }
    case "Switch":
      return checkSwitch(cx, s, env, out);
    case "Block": {
      const body: TStmt[] = [];
      const after = checkBlock(cx, s.body, env, body);
      out.push({ k: "block", body: body });
      return after;
    }
    case "Empty":
      return env;
  }
}

// tsc narrows the discriminant reference in each clause (narrowTypeBySwitchOnDiscriminant) and, when
// it is a discriminant property, also its object. A clause with an empty body forms a group with the
// next clause: control enters the body of a group from the switch, when one of the group's cases
// matches, or by falling through from the previous group (tsc's bindCaseBlock). Without a default
// clause, control also leaves the switch when no case matches, unless the case values cover the
// discriminant's type (isExhaustiveSwitchStatement).
function checkSwitch(cx: Cx, s: Stmt & { kind: "Switch" }, env: Env, out: TStmt[]): Env {
  const disc0 = unparen(s.disc);
  if (disc0.kind === "Unary" && disc0.op === "typeof") {
    report(
      cx,
      s.disc.pos,
      "switch on 'typeof' is not supported (tsc narrows the operand by the case values)",
    );
  } else if (disc0.kind === "Bool" && disc0.value) {
    report(cx, s.disc.pos, "'switch (true)' is not supported (tsc narrows by the conditions of the cases)");
  }
  const d = checkExpr(cx, s.disc, env, false);
  rejectUnknown(cx, d.ty, s.disc.pos, "switching on");
  const ref = narrowRef(cx, s.disc, env);
  const sym = newVarSym(cx, "switch", true, false, s.pos);
  sym.declared = d.ty;
  sym.ready = true;
  const discRead: Checked = { e: { k: "var", sym: sym }, ty: d.ty, rep: repOfType(d.ty) };
  const discLiteral = isLiteralTypeTsc(d.ty);
  const types: Type[] = [];
  const tests: (TExpr | undefined)[] = [];
  let hasDefault = false;
  for (const c of s.clauses) {
    if (c.test === undefined) {
      hasDefault = true;
      // tsc's getSwitchClauseTypes gives never for the default clause
      types.push(NEVER);
      tests.push(undefined);
      continue;
    }
    // The case expressions have no side effects, so the environment does not change
    const r = checkExpr(cx, c.test, cloneEnv(env), false);
    if (hasSideEffect(r.e)) report(cx, c.test.pos, "case expressions with side effects are not supported");
    // tsc (checkSwitchStatement) compares literal types as they are and other types after widening
    const bothLiteral = discLiteral && isLiteralTypeTsc(r.ty);
    const caseT = bothLiteral ? r.ty : widen(r.ty);
    const discT = bothLiteral ? d.ty : widen(d.ty);
    if (!caseComparable(caseT, discT)) {
      report(
        cx,
        c.test.pos,
        "Type '" + typeToString(caseT) + "' is not comparable to type '" + typeToString(discT) + "'.",
      );
    } else if (hasMember(d.ty, "arr") && hasMember(r.ty, "arr")) {
      report(cx, c.test.pos, "comparing arrays is not supported");
    }
    types.push(r.ty);
    tests.push(equalityExpr("===", discRead, r));
  }
  const exhaustive = !hasDefault && isExhaustiveSwitch(d.ty, types);
  const ctx: LoopCtx = { breaks: [], conts: [], isSwitch: true };
  cx.loops.push(ctx);
  const bodies: TStmt[][] = [];
  let fall = deadEnv();
  let i = 0;
  while (i < s.clauses.length) {
    const start = i;
    let clause = s.clauses[i];
    while (clause !== undefined && clause.body.length === 0 && i + 1 < s.clauses.length) {
      bodies.push([]);
      i += 1;
      clause = s.clauses[i];
    }
    if (clause === undefined) break;
    const entry = cloneEnv(env);
    if (ref !== undefined) {
      narrowIn(entry, ref, { k: "clause", types: types, start: start, end: i + 1 }, true);
    }
    const body: TStmt[] = [];
    fall = checkBlock(cx, clause.body, joinEnvs([entry, fall]), body);
    bodies.push(body);
    i += 1;
  }
  cx.loops.pop();
  const exits = [fall].concat(ctx.breaks);
  if (!hasDefault && !exhaustive) {
    const none = cloneEnv(env);
    if (ref !== undefined) narrowIn(none, ref, { k: "clause", types: types, start: 0, end: 0 }, true);
    exits.push(none);
  }
  out.push({
    k: "switch",
    sym: sym,
    init: coerceTo(d, d.ty),
    tests: tests,
    bodies: bodies,
    exhaustive: exhaustive,
  });
  return joinEnvs(exits);
}

// tsc reports TS2678 unless the discriminant's type is comparable to the case's type, which holds when
// the case's type is undefined (isTypeEqualityComparableTo), or the case's type is comparable to the
// discriminant's type; never is comparable to every type
function caseComparable(caseT: Type, discT: Type): boolean {
  if (caseT.length === 0 || discT.length === 0 || typeEquals(caseT, UNDEFINED)) return true;
  return typesComparable(discT, caseT);
}

function checkForOf(cx: Cx, s: Stmt & { kind: "ForOf" }, env: Env, out: TStmt[]): Env {
  // The iterated expression is evaluated in the scope of the loop variable, which is not yet
  // initialized there: `for (const x of x)` throws a ReferenceError
  const scope = withScope(cx);
  const sym = newVarSym(cx, s.name, s.decl === "const", false, s.namePos);
  scope.names.set(s.name, { k: "var", sym: sym });
  const iter = checkExpr(cx, s.iter, env, false);
  const elem = arrayElem(iter.ty);
  if (elem === undefined && !failed(iter)) {
    if (hasMember(iter.ty, "undef")) {
      report(cx, s.iter.pos, "Object is possibly 'undefined'.");
    } else if (iter.rep === "str") {
      report(cx, s.iter.pos, "for-of over strings is not supported");
    } else {
      report(
        cx,
        s.iter.pos,
        "Type '" + typeToString(iter.ty) +
          "' must have a '[Symbol.iterator]()' method that returns an iterator.",
      );
    }
  }
  sym.declared = elem === undefined ? NEVER : elem;
  sym.ready = true;
  const l = checkLoop(cx, env, undefined, s.body, undefined, sym);
  popScope(cx, scope);
  out.push({ k: "forof", sym: sym, iter: iter.e, body: l.pass.body });
  return l.after;
}

// ---- Program ----

function declareFunction(cx: Cx, top: Scope, f: FuncDecl): void {
  if (top.names.has(f.name)) {
    report(cx, f.pos, "Duplicate identifier '" + f.name + "'.");
    return;
  }
  const params: VarSym[] = [];
  const seen: string[] = [];
  for (const p of f.params) {
    if (seen.includes(p.name)) report(cx, p.pos, "Duplicate identifier '" + p.name + "'.");
    seen.push(p.name);
    const sym = newVarSym(cx, p.name, false, false, p.pos);
    sym.declared = resolveType(cx, p.type);
    sym.ready = true;
    params.push(sym);
  }
  let ret: Type | undefined = undefined;
  if (!(f.ret.kind === "TPrim" && f.ret.name === "void")) ret = resolveType(cx, f.ret);
  top.names.set(f.name, { k: "func", fn: { name: f.name, params: params, ret: ret, cname: "f_" + f.name } });
}

function hasReturn(stmts: Stmt[]): boolean {
  for (const s of stmts) {
    if (stmtHasReturn(s)) return true;
  }
  return false;
}

function stmtHasReturn(s: Stmt): boolean {
  switch (s.kind) {
    case "Return":
      return true;
    case "If":
      return stmtHasReturn(s.then) || (s.else !== undefined && stmtHasReturn(s.else));
    case "While":
    case "For":
    case "ForOf":
      return stmtHasReturn(s.body);
    case "Block":
      return hasReturn(s.body);
    case "Switch":
      for (const c of s.clauses) {
        if (hasReturn(c.body)) return true;
      }
      return false;
    default:
      return false;
  }
}

function checkFunctionBody(cx: Cx, top: Scope, f: FuncDecl): TFunc | undefined {
  const b = top.names.get(f.name);
  if (b === undefined || b.k !== "func") return undefined;
  const fn = b.fn;
  const scope: Scope = { names: new Map(), parent: top };
  for (const p of fn.params) scope.names.set(p.name, { k: "var", sym: p });
  cx.scope = scope;
  cx.func = f.name;
  cx.ret = fn.ret;
  predeclare(cx, scope, f.body, false);
  const body: TStmt[] = [];
  let env = newEnv();
  for (const s of f.body) env = checkStmt(cx, s, env, body);
  // tsc (checkAllCodePathsInNonVoidFunctionReturnOrThrow): a function returning exactly undefined
  // needs no return statement; otherwise one without any return statement must not reach its end,
  // and one with return statements may reach its end if its return type accepts undefined
  if (!env.dead && fn.ret !== undefined) {
    const explicit = hasReturn(f.body);
    if (typeEquals(fn.ret, UNDEFINED) || (explicit && acceptsUndefined(fn.ret))) {
      body.push({ k: "return", e: { k: "undef" } });
    } else if (!explicit) {
      report(
        cx,
        f.pos,
        "A function whose declared type is neither 'undefined', 'void', nor 'any' must return a value.",
      );
    } else {
      report(
        cx,
        f.pos,
        "Function lacks ending return statement and return type does not include 'undefined'.",
      );
    }
  }
  cx.scope = top;
  cx.func = undefined;
  cx.ret = undefined;
  return { sym: fn, body: body };
}

export function check(stmts: Stmt[], diags: Diag[]): TProgram {
  // The first pass only collects the assigned variables; its diagnostics and IR are discarded
  const assigned = new Map<string, boolean>();
  checkProgram(stmts, [], assigned, 1);
  return checkProgram(stmts, diags, assigned, 0);
}

function checkProgram(stmts: Stmt[], diags: Diag[], assigned: Map<string, boolean>, dry: number): TProgram {
  const top: Scope = { names: new Map(), parent: undefined };
  const cx: Cx = {
    diags: diags,
    dry: dry,
    scope: top,
    loops: [],
    func: undefined,
    topOrder: new Map(),
    topDone: 0,
    reads: new Map(),
    calls: new Map(),
    topCalls: [],
    ret: undefined,
    nextId: 0,
    assigned: assigned,
    types: new Map(),
    pending: [],
    nextObjId: 0,
    arrayDepth: 0,
    invalidations: 0,
  };
  declareTypes(cx, stmts);
  for (const s of stmts) {
    if (s.kind === "FuncDecl") declareFunction(cx, top, s);
  }
  predeclare(cx, top, stmts, true);
  const main: TStmt[] = [];
  let env = newEnv();
  for (const s of stmts) env = checkStmt(cx, s, env, main);
  const funcs: TFunc[] = [];
  for (const s of stmts) {
    if (s.kind !== "FuncDecl") continue;
    const f = checkFunctionBody(cx, top, s);
    if (f !== undefined) funcs.push(f);
  }
  checkTopLevelCalls(cx);
  const globals: VarSym[] = [];
  for (const b of top.names.values()) {
    if (b.k === "var" && b.sym.global) globals.push(b.sym);
  }
  return { funcs: funcs, main: main, globals: globals };
}

// tsc does not report a call from the top-level code to a function that reads a top-level const
// whose declaration has not run yet; JavaScript then throws a ReferenceError (TDZ). tsac rejects
// the call instead: every top-level variable that the callee reads, directly or through the
// functions it calls, must be declared before the call. Top-level declarations are not inside
// loops or conditions, so a call after a declaration in the source runs after it.
function checkTopLevelCalls(cx: Cx): void {
  const reported = new Map<number, boolean>();
  for (const c of cx.topCalls) {
    if (reported.has(c.pos)) continue;
    const v = readBeforeDeclaration(cx, c);
    if (v === undefined) continue;
    reported.set(c.pos, true);
    report(
      cx,
      c.pos,
      "'" + c.callee + "' can read '" + v.name + "' before its declaration has run (JavaScript throws a " +
        "ReferenceError); tsac requires the declaration to come before the call",
    );
  }
}

function readBeforeDeclaration(cx: Cx, c: TopCall): VarSym | undefined {
  const seen = new Map<string, boolean>();
  seen.set(c.callee, true);
  const work = [c.callee];
  for (let i = 0; i < work.length; i++) {
    const f = work[i];
    if (f === undefined) break;
    for (const v of cx.reads.get(f) ?? []) {
      const order = cx.topOrder.get(v.id);
      if (order !== undefined && order >= c.done) return v;
    }
    for (const g of cx.calls.get(f) ?? []) {
      if (seen.has(g)) continue;
      seen.set(g, true);
      work.push(g);
    }
  }
  return undefined;
}
