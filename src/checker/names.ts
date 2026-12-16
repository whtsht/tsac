import { Expr, Stmt } from "../ast.ts";
import { VarSym } from "../tir.ts";
import { SYMBOL, typeEquals } from "../types.ts";
import { Binding, ClosureCtx, Cx, NEVER, report, Scope } from "./context.ts";
import { captureVar } from "./closure.ts";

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

export function declaresAny(stmts: Stmt[], name: string): boolean {
  return declares(stmts, name, true, false) || declares(stmts, name, false, false);
}

interface NamespaceMember {
  isNamespace: boolean;
  binding: Binding | undefined;
}

export function namespaceMember(cx: Cx, e: Expr & { kind: "Member" }): NamespaceMember {
  const obj = e.object;
  if (obj.kind !== "Ident") return { isNamespace: false, binding: undefined };
  const ns = lookup(cx, obj.name);
  if (ns === undefined || ns.k !== "ns") return { isNamespace: false, binding: undefined };
  const t = ns.mod.exports.get(e.name);
  if (t === undefined || !t.value) {
    report(
      cx,
      e.pos,
      "Property '" + e.name + "' does not exist on type 'typeof import(\"" + ns.from + "\")'.",
    );
    return { isNamespace: true, binding: undefined };
  }
  return { isNamespace: true, binding: t.mod.top.names.get(t.local) };
}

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

// The variable that name denotes when its type is symbol.
export function symbolVar(cx: Cx, name: string): VarSym | undefined {
  const b = lookup(cx, name);
  return b !== undefined && b.k === "var" && typeEquals(b.sym.declared, SYMBOL) ? b.sym : undefined;
}

// The name of the class member that `[name]` stands for, where sym is the variable of the name. The name is
// the text of the identifier, so zelk needs each such name to hold a symbol that no other name holds, and
// rejects two symbols that share one name. tsc needs a constant (the type 'unique symbol').
export function symbolMemberName(cx: Cx, sym: VarSym, pos: number): string {
  if (!cx.freshSymbols.has(sym.id)) {
    report(
      cx,
      pos,
      "A computed property name must be a constant declared at the top level as Symbol() or " +
        "Symbol(description) (got '" + sym.name + "'); zelk names the property after the constant, so it " +
        "cannot tell that two names hold one symbol.",
    );
  }
  const first = cx.symbols.get(sym.name);
  if (first !== undefined && first !== sym.declPos) {
    report(cx, pos, "two symbols named '" + sym.name + "' as property names are not supported");
  }
  cx.symbols.set(sym.name, sym.declPos);
  return "[" + sym.name + "]";
}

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

export function isConstantSym(cx: Cx, sym: VarSym): boolean {
  return sym.isConst || !cx.assigned.has("" + sym.declPos);
}

export function isConstantName(cx: Cx, name: string, sym: VarSym): boolean {
  return isConstantSym(cx, sym) && !isImported(cx, name);
}

export function predeclare(cx: Cx, scope: Scope, stmts: Stmt[], isTopLevel: boolean): void {
  for (const s of stmts) {
    if (s.kind === "ClassDecl") {
      const b = scope.names.get(s.name);
      if (b !== undefined && b.k === "class" && b.cls.decl === s) {
        cx.topOrder.set(b.cls.sym.id, cx.topOrder.size);
        for (const p of b.cls.staticProps.values()) cx.topOrder.set(p.id, cx.topOrder.size);
      }
      continue;
    }
    if (s.kind === "ClassAlias") {
      const b = cx.mod.top.names.get(s.target);
      if (b === undefined || b.k !== "class") continue;
      if (scope.names.has(s.name)) {
        report(cx, s.pos, "Cannot redeclare block-scoped variable '" + s.name + "'.");
      } else scope.names.set(s.name, b);
      continue;
    }
    const nested = s.kind === "FuncDecl" && !isTopLevel;
    if (s.kind !== "VarDecl" && !nested) continue;
    if (scope.names.has(s.name)) {
      report(cx, s.pos, "Cannot redeclare block-scoped variable '" + s.name + "'.");
      continue;
    }
    const sym = newVarSym(cx, s.name, s.kind === "VarDecl" && s.decl === "const", isTopLevel, s.pos);
    scope.names.set(s.name, { k: "var", sym: sym });
    if (isTopLevel) cx.topOrder.set(sym.id, cx.topOrder.size);
  }
}
