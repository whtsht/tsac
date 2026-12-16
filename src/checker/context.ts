import { ClassDecl, Expr, Param, Stmt, TypeDecl, TypeNode } from "../ast.ts";
import { Diag } from "../diag.ts";
import { ClassDesc, FuncSym, isNullableRep, Rep, repOfType, TExpr, truthyKinds, VarSym } from "../tir.ts";
import { hasMember, isNumberType, Narrowing, ObjType, Type, TypeParamInfo, typeToString } from "../types.ts";

export type Binding =
  | { k: "var"; sym: VarSym }
  | { k: "func"; fn: FuncSym }
  | { k: "class"; cls: ClassSym }
  | { k: "ns"; mod: ModuleScope; from: string };

export interface ClassSym {
  name: string;
  obj: ObjType;
  decl: ClassDecl;
  base: ClassSym | undefined;
  ctor: FuncSym | undefined;
  init: FuncSym | undefined;
  methods: Map<string, FuncSym>;
  statics: Map<string, FuncSym>;
  staticProps: Map<string, VarSym>;
  desc: ClassDesc;
  sym: VarSym;
  escape: number | undefined;
  typeParams: TypeParamInfo[];
  mod: ModuleScope;
  generic: ClassSym | undefined;
  cname: string;
}

export interface GenericSrc {
  params: Param[];
  ret: TypeNode | undefined;
  body: Stmt[];
  pos: number;
  bindings: Map<string, Type>;
  mod: ModuleScope;
  self: Type | undefined;
}

interface InstanceBody {
  fn: FuncSym;
  params: Param[];
  body: Stmt[];
  pos: number;
  bindings: Map<string, Type>;
  mod: ModuleScope;
  ctor: ClassSym | undefined;
  name: string;
}

export interface Scope {
  names: Map<string, Binding>;
  parent: Scope | undefined;
}

export interface ModuleScope {
  top: Scope;
  types: Map<string, TypeEntry>;
  imports: Map<string, number>;
  used: Map<number, boolean>;
  exports: Map<string, ExportTarget>;
}

// The local binding that an exported name resolves to (ECMA-262 ResolveExport), and whether the export
// carries its type and its value meaning.
export interface ExportTarget {
  mod: ModuleScope;
  local: string;
  type: boolean;
  value: boolean;
}

export interface Env {
  dead: boolean;
  vars: Map<string, Type>;
}

export interface LoopCtx {
  breaks: Env[];
  conts: Env[];
  isSwitch: boolean;
}

export interface VarWrite {
  sym: VarSym;
  ty: Type;
}

export interface Cx {
  diags: Diag[];
  dry: number;
  mod: ModuleScope;
  scope: Scope;
  loops: LoopCtx[];
  func: string | undefined;
  topOrder: Map<number, number>;
  topDone: number;
  reads: Map<string, VarSym[]>;
  calls: Map<string, string[]>;
  topCalls: TopCall[];
  ret: Type | undefined;
  nextId: number;
  assigned: Map<string, boolean>;
  closureAssigned: Map<string, boolean>;
  sharedKeys: Map<string, boolean>;
  pending: PendingObj[];
  aliasDepth: number;
  nextObjId: number;
  instanceNames: Map<string, boolean>;
  arrayDepth: number;
  invalidations: number;
  assignedLog: VarWrite[] | undefined;
  writes: Map<string, Writes>;
  summaries: Map<string, Writes> | undefined;
  classes: Map<number, ClassSym>;
  ctor: ClassSym | undefined;
  genericClasses: Map<number, TypeEntry>;
  typeParams: Map<string, Type>;
  // The alias body being resolved, whose params typeParams is. Each function that sets typeParams while
  // types are resolved sets alias as well.
  alias: AliasScope | undefined;
  // The type literals of generic type alias bodies, by object id.
  aliasLiterals: Map<number, AliasLiteral>;
  closures: ClosureCtx[];
  arrows: number;
  generics: Map<string, GenericSrc>;
  fnInstances: Map<string, FuncSym>;
  instanceBodies: InstanceBody[];
  instance: string | undefined;
  constraints: { arg: Type; constraint: Type; pos: number }[];
  // The declaration position of the symbol that each computed member name '[X]' stands for.
  symbols: Map<string, number>;
  // The ids of the top-level constants initialized with a call of Symbol: each holds a symbol that no other
  // name holds.
  freshSymbols: Set<number>;
  // The arguments of the call being checked and the variables, declared around the call, that hold the tuples
  // spread into them (see spreadTuples).
  spreadCall: { args: Expr[]; temps: VarSym[] } | undefined;
}

export interface Writes {
  all: boolean;
  props: Map<string, boolean>;
  elems: boolean;
  missing: boolean;
}

export interface ClosureCtx {
  scope: Scope;
  env: Env;
  ctor: ClassSym | undefined;
  pos: number;
  caps: VarSym[];
  values: TExpr[];
}

export interface TypeEntry {
  decl: TypeDecl;
  isClass: boolean;
  base: { name: string; args: TypeNode[] | undefined; pos: number } | undefined;
  mod: ModuleScope;
  type: Type | undefined;
  params: TypeParamInfo[];
  instances: Map<string, ObjType>;
  // The instances of a generic type alias whose body is not an object type, by the keys of its arguments,
  // and the instances of the type literals in its body (see literalInstance in resolve.ts).
  aliasInstances: Map<string, Type>;
  literals: Map<string, ObjType>;
  resolving: boolean;
  depth: number;
}

export interface PendingObj {
  obj: ObjType;
  node: TypeNode & { kind: "TObject" };
  mod: ModuleScope;
  params: Map<string, Type>;
  // The `extends` clause of an interface, and the object types that resolveProps resolves it to.
  bases: TypeNode[];
  baseObjs: { obj: ObjType; pos: number }[];
  // Created in a pass that reports no errors, such as an instance of a generic type alias: resolving
  // the properties later reports none either.
  dry: boolean;
  alias: AliasScope | undefined;
}

// The body of a generic type alias resolved with the arguments args, which params binds to the type
// parameters of the alias by name.
export interface AliasScope {
  entry: TypeEntry;
  args: Type[];
  params: Map<string, Type>;
}

// A type literal in the body of a generic type alias, with the instance of the alias that it belongs to.
export interface AliasLiteral {
  scope: AliasScope;
  node: TypeNode & { kind: "TObject" };
}

export interface TopCall {
  callee: FuncSym;
  pos: number;
  done: number;
}

export interface Checked {
  e: TExpr;
  ty: Type;
  rep: Rep;
}

export interface CondResult {
  e: TExpr;
  ty: Type;
  rep: Rep;
  t: Env;
  f: Env;
  n: Narrowing;
}

export const NEVER: Type = [];

export const NO_NARROWING: Narrowing = { k: "none" };

export const ALIAS_LEVELS = 5;

export const SPREAD_ARGUMENT =
  "A spread argument is only supported for the rest parameter of a function declared in the program.";

export function report(cx: Cx, pos: number, message: string): void {
  if (cx.dry !== 0) return;
  const inst = cx.instance;
  if (inst === undefined) {
    cx.diags.push({ pos: pos, message: message });
    return;
  }
  for (const d of cx.diags) {
    if (d.pos === pos) return;
  }
  cx.diags.push({ pos: pos, message: message + " (in the instance '" + inst + "')" });
}

export function errorResult(): Checked {
  return { e: { k: "num", v: 0 }, ty: NEVER, rep: "f64" };
}

export function coerce(r: Checked, rep: Rep): TExpr {
  if (r.rep === rep || rep === "void" || r.rep === "void") return r.e;
  if (rep === "val") return { k: "box", e: r.e };
  if (r.rep === "val" || isNullableRep(r.rep)) return { k: "unbox", rep: rep, e: r.e };
  return r.e;
}

export function coerceTo(r: Checked, t: Type): TExpr {
  return coerce(r, repOfType(t));
}

export function neverMessage(what: string): string {
  return what + " has type 'never' here; zelk does not support using such a value";
}

export function arityOk(cx: Cx, pos: number, got: number, required: number, max: number): boolean {
  if (got >= required && got <= max) return true;
  report(
    cx,
    pos,
    "Expected " + (required === max ? "" + max : required + "-" + max) + " arguments, but got " + got + ".",
  );
  return false;
}

export function failed(r: Checked): boolean {
  return r.ty.length === 0 && r.e.k === "num";
}

export function acceptsUndefined(t: Type): boolean {
  return hasMember(t, "undef") || hasMember(t, "unknown");
}

export function reportReceiver(cx: Cx, r: Checked, pos: number): boolean {
  const message = receiverError(r);
  if (message !== undefined) report(cx, pos, message);
  return message !== undefined;
}

function receiverError(r: Checked): string | undefined {
  if (hasMember(r.ty, "unknown")) return "Object is of type 'unknown'.";
  const isNull = hasMember(r.ty, "null");
  const isUndef = hasMember(r.ty, "undef");
  if (isNull && isUndef) return "Object is possibly 'null' or 'undefined'.";
  if (isNull) return "Object is possibly 'null'.";
  if (isUndef) return "Object is possibly 'undefined'.";
  return undefined;
}

export function unparen(e: Expr): Expr {
  let cur = e;
  while (cur.kind === "Paren") cur = cur.expr;
  return cur;
}

export function requireNumber(cx: Cx, r: Checked, pos: number): void {
  if (!isNumberType(r.ty)) {
    report(
      cx,
      pos,
      "An arithmetic operand must be of type 'number' (got '" + typeToString(r.ty) + "').",
    );
  }
}

export function condTest(c: { e: TExpr; ty: Type; rep: Rep }): TExpr {
  return c.rep === "bool" ? c.e : { k: "truthy", e: c.e, kinds: truthyKinds(c.ty) };
}
