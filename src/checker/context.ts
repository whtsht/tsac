// State of the checker shared by its modules: the checker context, environments, results of
// checking expressions, and diagnostics.

import { Expr, TypeDecl, TypeNode } from "../ast.ts";
import { Diag } from "../diag.ts";
import { FuncSym, Rep, repOfType, TExpr, VarSym } from "../tir.ts";
import { hasMember, isBooleanType, isNumberType, Narrowing, ObjType, Type, typeToString } from "../types.ts";

export type Binding = { k: "var"; sym: VarSym } | { k: "func"; fn: FuncSym };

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
  // tsc's narrowed types of references (keys: see Ref); a missing entry means the declared type
  vars: Map<string, Type>;
  // Narrowed types that describe the values. They are created like tsc's, but are also discarded where
  // a reference below a property may change while tsc keeps its narrowing: at calls to user-defined
  // functions (all property references) and at writes to a property (all references through a
  // property of that name, which may be the same object).
  sound: Map<string, Type>;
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
  // Declaration positions (VarSym.declPos) of variables that are assigned after their declaration
  assigned: Map<string, boolean>;
  // Object types whose properties are not resolved yet (see resolveType)
  pending: PendingObj[];
  nextObjId: number;
  // Number of array element types and Map value types being resolved (see resolveTypeNode)
  arrayDepth: number;
  // Number of invalidations of sound narrowings (see invalidateAll) checked so far
  invalidations: number;
}

export interface TypeEntry {
  decl: TypeDecl;
  // The module that declares the type, whose names the declaration refers to
  mod: ModuleScope;
  // undefined until resolved
  type: Type | undefined;
  resolving: boolean;
  // Cx.arrayDepth when the resolution started
  depth: number;
}

interface PendingObj {
  obj: ObjType;
  node: TypeNode & { kind: "TObject" };
  mod: ModuleScope;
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
  if (cx.dry === 0) cx.diags.push({ pos: pos, message: message });
}

export function errorResult(): Checked {
  return { e: { k: "num", v: 0 }, ty: NEVER, rep: "f64" };
}

// Converts a checked value to the representation of the location it is stored in. Unboxing is only
// requested where the static type guarantees the tag. Other mismatches occur only together with a
// reported type error.
export function coerce(r: Checked, rep: Rep): TExpr {
  if (r.rep === rep || rep === "void" || r.rep === "void") return r.e;
  if (rep === "val") return { k: "box", e: r.e };
  if (r.rep === "val") return { k: "unbox", rep: rep, e: r.e };
  return r.e;
}

export function coerceTo(r: Checked, t: Type): TExpr {
  return coerce(r, repOfType(t));
}

// tsc accepts any use of a value of type never, but the value of a narrowed reference can exist at
// run time: tsc does not undo the narrowing of `a.length` when `a.push` changes the length. For a
// variable, never means the code is unreachable, but its C representation still has to fit.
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
  if (hasMember(r.ty, "undef")) return "Object is possibly 'undefined'.";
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

export function requireBoolean(cx: Cx, ty: Type, pos: number): void {
  if (!isBooleanType(ty)) {
    report(
      cx,
      pos,
      "a condition must be of type 'boolean' (got '" + typeToString(ty) +
        "'); tsac does not convert other types to boolean",
    );
  }
}
