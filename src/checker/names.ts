// Scopes and variable symbols.

import { Expr, Stmt } from "../ast.ts";
import { VarSym } from "../tir.ts";
import { Binding, ClosureCtx, Cx, NEVER, report, Scope } from "./context.ts";
import { captureVar } from "./closure.ts";

// Whether stmts declare name at the top level, as a type if types is true and as a value otherwise (a
// class declares both); only exported declarations count if exportedOnly is true
export function declares(stmts: Stmt[], name: string, types: boolean, exportedOnly: boolean): boolean {
  for (const s of stmts) {
    if (s.kind !== "TypeDecl" && s.kind !== "FuncDecl" && s.kind !== "VarDecl" && s.kind !== "ClassDecl") {
      continue;
    }
    if (s.name !== name) continue;
    if (s.kind !== "ClassDecl" && (s.kind === "TypeDecl") !== types) continue;
    if (!exportedOnly || s.exported) return true;
  }
  return false;
}

// Whether stmts declare name at the top level as a type or as a value
export function declaresAny(stmts: Stmt[], name: string): boolean {
  return declares(stmts, name, true, false) || declares(stmts, name, false, false);
}

// The binding of `ns.name` when e is that expression and ns is a namespace import: the value that the
// module exports as name. Returns undefined when there is no such value, after reporting an error.
// Returns undefined without a report, and sets isNamespace to false, when the object of e is not a
// namespace.
interface NamespaceMember {
  isNamespace: boolean;
  binding: Binding | undefined;
}

export function namespaceMember(cx: Cx, e: Expr & { kind: "Member" }): NamespaceMember {
  const obj = e.object;
  if (obj.kind !== "Ident") return { isNamespace: false, binding: undefined };
  const ns = lookup(cx, obj.name);
  if (ns === undefined || ns.k !== "ns") return { isNamespace: false, binding: undefined };
  if (!declares(ns.body, e.name, false, true)) {
    report(
      cx,
      e.pos,
      "Property '" + e.name + "' does not exist on type 'typeof import(\"" + ns.from + "\")'.",
    );
    return { isNamespace: true, binding: undefined };
  }
  // Every module declares its values before any code is checked, so the binding is missing only when
  // its declaration has been reported as an error
  return { isNamespace: true, binding: ns.mod.top.names.get(e.name) };
}

// Finds the binding of name. A reference to an imported binding marks its import declaration as
// used (ModuleScope.used). A variable declared outside of the arrow functions whose bodies contain the
// reference is captured (see captureVar).
export function lookup(cx: Cx, name: string): Binding | undefined {
  let s: Scope | undefined = cx.scope;
  let crossed = 0;
  while (s !== undefined) {
    const b = s.names.get(name);
    if (b !== undefined) {
      const decl = s.parent === undefined ? cx.mod.imports.get(name) : undefined;
      if (decl !== undefined) cx.mod.used.set(decl, true);
      if (crossed > 0 && b.k === "var") return captureVar(cx, b, crossed);
      return b;
    }
    const c = cx.closures[cx.closures.length - 1 - crossed];
    if (c !== undefined && c.scope === s) crossed += 1;
    s = s.parent;
  }
  return undefined;
}

// The number of arrow functions whose bodies contain the reference to name and do not declare name. The
// scope of the parameters of an arrow function also holds the variables that it captures, which are
// declared outside of it.
export function closuresCrossed(cx: Cx, name: string): number {
  let s: Scope | undefined = cx.scope;
  let crossed = 0;
  while (s !== undefined) {
    const c = cx.closures[cx.closures.length - 1 - crossed];
    const atClosure = c !== undefined && c.scope === s;
    const b = s.names.get(name);
    if (b !== undefined && !(atClosure && c !== undefined && b.k === "var" && isCapture(c, b.sym))) {
      return crossed;
    }
    if (atClosure) crossed += 1;
    s = s.parent;
  }
  return crossed;
}

function isCapture(c: ClosureCtx, sym: VarSym): boolean {
  for (const v of c.caps) {
    if (v === sym) return true;
  }
  return false;
}

export function isImported(cx: Cx, name: string): boolean {
  let s: Scope | undefined = cx.scope;
  while (s !== undefined) {
    if (s.names.has(name)) return s.parent === undefined && cx.mod.imports.has(name);
    s = s.parent;
  }
  return false;
}

export function newVarSym(
  cx: Cx,
  name: string,
  isConst: boolean,
  isTopLevel: boolean,
  declPos: number,
): VarSym {
  const id = cx.nextId;
  cx.nextId += 1;
  if (cx.closureAssigned.has("" + declPos)) cx.sharedKeys.set("" + id, true);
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
    global: false,
    cell: false,
    forHead: false,
    uninit: false,
  };
}

// tsc's isConstantVariable, or a parameter or `let` variable for which isSymbolAssigned is false
export function isConstantSym(cx: Cx, sym: VarSym): boolean {
  return sym.isConst || !cx.assigned.has("" + sym.declPos);
}

// tsc's isConstantReference for an identifier name that refers to sym. tsc resolves the identifier to
// the symbol of the import declaration when the name is imported, which is not a constant variable.
export function isConstantName(cx: Cx, name: string, sym: VarSym): boolean {
  return isConstantSym(cx, sym) && !isImported(cx, name);
}

// Block-scoped declarations are visible in the whole block, so they are registered before the
// statements are checked. A reference that reaches a declaration before it is checked is a use
// before declaration (which tsc reports and which would throw a ReferenceError at run time).
export function predeclare(cx: Cx, scope: Scope, stmts: Stmt[], isTopLevel: boolean): void {
  for (const s of stmts) {
    if (s.kind === "ClassDecl") {
      // The class is declared by declareClass
      const b = scope.names.get(s.name);
      if (b !== undefined && b.k === "class" && b.cls.decl === s) {
        cx.topOrder.set(b.cls.sym.id, cx.topOrder.size);
        for (const p of b.cls.staticProps.values()) cx.topOrder.set(p.id, cx.topOrder.size);
      }
      continue;
    }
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
