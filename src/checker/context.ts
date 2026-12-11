// State of the checker shared by its modules: the checker context, environments, results of
// checking expressions, and diagnostics.

import { ClassDecl, Expr, Param, Stmt, TypeDecl, TypeNode } from "../ast.ts";
import { Diag } from "../diag.ts";
import {
  ClassDesc,
  FuncSym,
  isNullableRep,
  Rep,
  repOfType,
  TExpr,
  truthyKinds,
  TStmt,
  VarSym,
} from "../tir.ts";
import { hasMember, isNumberType, Narrowing, ObjType, Type, TypeParamInfo, typeToString } from "../types.ts";

// A namespace import (`import * as ns`) binds ns to the module whose top-level statements are body
// and whose scope is mod; from is the module specifier, for diagnostics
export type Binding =
  | { k: "var"; sym: VarSym }
  | { k: "func"; fn: FuncSym }
  | { k: "class"; cls: ClassSym }
  | { k: "ns"; mod: ModuleScope; body: Stmt[]; from: string };

// A class: its instance type, its base class, the functions of its constructor (undefined when the
// class declares none), of the methods it declares, whose first parameter is `this`, and of the static
// methods it declares, its run-time
// descriptor, and a variable that stands for the class binding in the check of top-level calls.
// JavaScript initializes the binding when the declaration runs; the variable is never read at run
// time. init is the constructor that `new` runs: ctor, or else the one that the base class runs (a
// class without a constructor passes its arguments to that of its base class). escape is the position
// of the first use of `this` in ctor other than a property access, which lets other code see the
// instance before the constructors of derived classes have assigned their properties.
export interface ClassSym {
  name: string;
  obj: ObjType;
  decl: ClassDecl;
  base: ClassSym | undefined;
  ctor: FuncSym | undefined;
  init: FuncSym | undefined;
  methods: Map<string, FuncSym>;
  statics: Map<string, FuncSym>;
  // The static properties, which are top-level constants initialized where the class is declared
  staticProps: Map<string, VarSym>;
  desc: ClassDesc;
  sym: VarSym;
  escape: number | undefined;
  // The type parameters of a generic class; empty for other classes. mod is the declaring module.
  typeParams: TypeParamInfo[];
  mod: ModuleScope;
  // For an instance of a generic class with type arguments other than its own type parameters: the
  // generic class, which holds the declaration, the statics and the facts its body check finds
  generic: ClassSym | undefined;
  // The prefix of the C names of its functions
  cname: string;
}

// A generic function or method that is instantiated for type arguments without type parameters:
// its declaration, the types of the type parameters of its class (bindings, empty for a function and a
// static method), its module and, for a method, the instance type of its class
export interface GenericSrc {
  params: Param[];
  ret: TypeNode | undefined;
  body: Stmt[];
  pos: number;
  bindings: Map<string, Type>;
  mod: ModuleScope;
  self: Type | undefined;
}

// A body of an instance of a generic function or class that is checked with the type parameters
// standing for the types in bindings; ctor is the class of a constructor
interface InstanceBody {
  fn: FuncSym;
  body: Stmt[];
  pos: number;
  bindings: Map<string, Type>;
  mod: ModuleScope;
  ctor: ClassSym | undefined;
  name: string;
  // The statements that start the body (see paramChecks)
  checks: TStmt[];
}

// A scope; the scope without a parent is the top-level scope of a module, which also holds the
// bindings that the module imports
export interface Scope {
  names: Map<string, Binding>;
  parent: Scope | undefined;
}

// A module being checked: its top-level scope, its interfaces and type aliases (types have their own
// namespace; both include the imported names), and the names it imports with the index of the import
// declaration of each
export interface ModuleScope {
  top: Scope;
  types: Map<string, TypeEntry>;
  imports: Map<string, number>;
  // Indexes of the import declarations that import a name referenced as a value
  used: Map<number, boolean>;
}

export interface Env {
  // True when the program point is unreachable
  dead: boolean;
  // Narrowed types of references (keys: see Ref); a missing entry means the declared type. Unlike
  // tsc's, the narrowings of references below a property are discarded where they may change: at calls
  // (the references that the called function can change, see invalidateCall) and at writes to a property
  // (all references through a property of that name, which may be the same object).
  vars: Map<string, Type>;
}

// A loop or a switch statement: the environments at its break statements and, for a loop, at its
// continue statements
export interface LoopCtx {
  breaks: Env[];
  conts: Env[];
  isSwitch: boolean;
}

export interface Cx {
  diags: Diag[];
  dry: number;
  // The module whose code is being checked; scope is inside its top-level scope
  mod: ModuleScope;
  scope: Scope;
  loops: LoopCtx[];
  // C name (FuncSym.cname) of the function whose body is being checked; undefined for the top-level code
  func: string | undefined;
  // For the check of top-level calls (checkTopLevelCalls): the position of each top-level
  // variable (by VarSym.id) among the top-level declarations, the number of top-level declarations
  // checked so far, the top-level variables each function reads, the functions each function
  // calls (both by C name), and the calls in the top-level code. Positions follow the order in which
  // the modules are evaluated.
  topOrder: Map<number, number>;
  topDone: number;
  reads: Map<string, VarSym[]>;
  calls: Map<string, string[]>;
  topCalls: TopCall[];
  // Return type of the current function; undefined means void
  ret: Type | undefined;
  nextId: number;
  // Declaration positions (VarSym.declPos) of variables that are assigned after their declaration, and of
  // those among them that an arrow function assigns where it does not declare them
  assigned: Map<string, boolean>;
  closureAssigned: Map<string, boolean>;
  // The keys in Env.vars of the variables whose declaration positions are in closureAssigned. A call can
  // run such an arrow function, so their narrowings are discarded at the calls that can run an arrow
  // function (see invalidateAll and invalidateCall).
  sharedKeys: Map<string, boolean>;
  // Object types whose properties are not resolved yet (see resolveType)
  pending: PendingObj[];
  nextObjId: number;
  // Number of array element types and Map value types being resolved (see resolveTypeNode)
  arrayDepth: number;
  // Number of invalidations of narrowings (see invalidateAll) checked so far
  invalidations: number;
  // The writes of each function body checked in this pass, by C name (FuncSym.cname), not including
  // those of the functions it calls. The writes of an arrow function's body are counted in the function
  // that contains it.
  writes: Map<string, Writes>;
  // The writes of each function including those of the functions it can call, computed from the
  // previous passes (see summarizeWrites); undefined in the first pass, where a call can write anything
  summaries: Map<string, Writes> | undefined;
  // Classes by the id of their instance types
  classes: Map<number, ClassSym>;
  // The class whose constructor is being checked. Until every property is assigned, `this` is only used
  // to read and write properties (see checkThis).
  ctor: ClassSym | undefined;
  // Whether `this` in the body being checked is an instance of exactly its class (see variance.ts)
  exactThis: boolean;
  // The accesses that are rejected if a value of another instance type is converted to the type obj
  // (see checkCovariantAccess); instance is the value of Cx.instance where they are
  covariantUses: { obj: ObjType; pos: number; message: string; instance: string | undefined }[];
  // The entries of the generic classes by the ids of their own instance types
  genericClasses: Map<number, TypeEntry>;
  // The type parameters in scope by name, while the types of a generic declaration are resolved and
  // while its body is checked
  typeParams: Map<string, Type>;
  // The arrow functions whose bodies are being checked, the innermost last
  closures: ClosureCtx[];
  // Number of arrow functions checked so far, which numbers their C functions
  arrows: number;
  // The generic functions and methods by C name, the instances of generic functions and methods by
  // the C name of the generic one and the key of the type arguments, and the instance bodies to check
  generics: Map<string, GenericSrc>;
  fnInstances: Map<string, FuncSym>;
  instanceBodies: InstanceBody[];
  // The name of the instance whose body is being checked
  instance: string | undefined;
  // The type arguments of generic classes and the constraints they must satisfy, checked at the end
  constraints: { arg: Type; constraint: Type; pos: number }[];
}

// The narrowed references that running a function can change. A function that calls a function value
// (all) can run any arrow function. Properties are named rather than identified by object, since another
// reference may name the same object. elems means that it can write or remove an element of some array,
// and missing that it can append one, which changes only element references that may be missing.
export interface Writes {
  all: boolean;
  props: Map<string, boolean>;
  elems: boolean;
  missing: boolean;
}

// An arrow function whose body is being checked. scope holds its parameters; a reference from the body to
// a variable declared outside of it captures the variable (see captureVar). env is the environment where
// the arrow function is created, ctor the value of Cx.ctor there and pos the position of `=>`. caps are
// the variables of the body that hold the captured values, and values the expressions that compute these
// values where the function is created.
export interface ClosureCtx {
  scope: Scope;
  env: Env;
  ctor: ClassSym | undefined;
  pos: number;
  caps: VarSym[];
  values: TExpr[];
}

// The type of a class is registered with a TypeDecl of an interface with the class's properties
export interface TypeEntry {
  decl: TypeDecl;
  isClass: boolean;
  // For a class declared with `extends`: the name of its base class
  base: { name: string; args: TypeNode[] | undefined; pos: number } | undefined;
  // The module that declares the type, whose names the declaration refers to
  mod: ModuleScope;
  // undefined until resolved
  type: Type | undefined;
  // For a generic class: its type parameters, set when it is resolved, and its instance types by the key
  // of their type arguments (see classInstanceType)
  params: TypeParamInfo[];
  instances: Map<string, ObjType>;
  resolving: boolean;
  // Cx.arrayDepth when the resolution started
  depth: number;
}

// params are the type parameters in scope where the properties are declared (Cx.typeParams)
export interface PendingObj {
  obj: ObjType;
  node: TypeNode & { kind: "TObject" };
  mod: ModuleScope;
  params: Map<string, Type>;
}

// A call in the top-level code; done is Cx.topDone at the call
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

// Maximum number of aliased conditions tsc inlines into one another
export const ALIAS_LEVELS = 5;

export function report(cx: Cx, pos: number, message: string): void {
  if (cx.dry !== 0) return;
  const inst = cx.instance;
  if (inst === undefined) {
    cx.diags.push({ pos: pos, message: message });
    return;
  }
  // The check of the generic body reports the errors that do not depend on the type arguments
  for (const d of cx.diags) {
    if (d.pos === pos) return;
  }
  cx.diags.push({ pos: pos, message: message + " (in the instance '" + inst + "')" });
}

export function errorResult(): Checked {
  return { e: { k: "num", v: 0 }, ty: NEVER, rep: "f64" };
}

// Converts a checked value to the representation of the location it is stored in. Unboxing is only
// requested where the static type guarantees the tag, or that a nullable pointer is not undefined or
// null. A pointer is stored unchanged in a location of its nullable representation. Other mismatches
// occur only together with a reported type error.
export function coerce(r: Checked, rep: Rep): TExpr {
  if (r.rep === rep || rep === "void" || r.rep === "void") return r.e;
  if (rep === "val") return { k: "box", e: r.e };
  if (r.rep === "val" || isNullableRep(r.rep)) return { k: "unbox", rep: rep, e: r.e };
  return r.e;
}

export function coerceTo(r: Checked, t: Type): TExpr {
  return coerce(r, repOfType(t));
}

// A reference narrowed to never is read only in unreachable code, but the C code for the read still
// needs a representation for its value.
export function neverMessage(what: string): string {
  return what + " has type 'never' here; tsac does not support using such a value";
}

// Whether the expression failed to check (its error is already reported)
export function failed(r: Checked): boolean {
  return r.ty.length === 0 && r.e.k === "num";
}

// Message for a property access or method call on `r` that tsc rejects before looking at the
// property because the value can be undefined
export function receiverError(r: Checked): string | undefined {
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

// The test of a condition: its value when that is a boolean, otherwise the value converted with
// ToBoolean (0, -0, NaN, "", null and undefined are false, and arrays, objects and maps are true)
export function condTest(c: { e: TExpr; ty: Type; rep: Rep }): TExpr {
  return c.rep === "bool" ? c.e : { k: "truthy", e: c.e, kinds: truthyKinds(c.ty) };
}
