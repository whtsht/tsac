// Scopes and variable symbols.

import { Stmt } from "../ast.ts";
import { VarSym } from "../tir.ts";
import { Binding, Cx, NEVER, report, Scope } from "./context.ts";

export function lookup(cx: Cx, name: string): Binding | undefined {
  let s: Scope | undefined = cx.scope;
  while (s !== undefined) {
    const b = s.names.get(name);
    if (b !== undefined) return b;
    s = s.parent;
  }
  return undefined;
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
  };
}

// tsc's isConstantVariable, or a parameter or `let` variable for which isSymbolAssigned is false
export function isConstantSym(cx: Cx, sym: VarSym): boolean {
  return sym.isConst || !cx.assigned.has("" + sym.declPos);
}

// Block-scoped declarations are visible in the whole block, so they are registered before the
// statements are checked. A reference that reaches a declaration before it is checked is a use
// before declaration (which tsc reports and which would throw a ReferenceError at run time).
export function predeclare(cx: Cx, scope: Scope, stmts: Stmt[], isTopLevel: boolean): void {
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
