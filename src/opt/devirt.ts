// Devirtualization of method calls.
//
// A method call goes through the vtable of the receiver's class (TExpr "method"). The call runs one
// method when every class that the receiver can have at run time has the same method in the slot; it
// is then called directly, so that the C compiler can inline it. Two facts bound the classes.
//
// - The sound type system guarantees that the receiver is an instance of the class of its static type,
//   of a class derived from it, or, for an instance of a generic class, of another instance of the class
//   that is converted to it by covariance, or of a class derived from such an instance.
// - The whole program is compiled at once, so the classes whose instances exist are those that some
//   `new` expression creates.

import { ClassDesc, FuncSym, TExpr } from "../tir.ts";

export function devirtualize(exprs: TExpr[]): void {
  // The classes that `new` creates, by layout id
  const created = new Map<string, ClassDesc>();
  for (const e of exprs) {
    if (e.k === "new" && e.layout.cls !== undefined) created.set(e.layout.id, e.layout.cls);
  }
  for (const e of exprs) {
    if (e.k === "method") e.direct = singleTarget(e.fn, e.cls, created);
  }
}

// The method that every created class that a receiver of static class cls can have runs for the slot of
// fn, or undefined when they run different methods or no such class is created
function singleTarget(fn: FuncSym, cls: ClassDesc, created: Map<string, ClassDesc>): FuncSym | undefined {
  const slot = fn.vslot;
  if (slot === undefined) return undefined;
  const roots = staticClasses(cls);
  let target: FuncSym | undefined = undefined;
  for (const c of created.values()) {
    if (!derivesFromAny(c, roots)) continue;
    const m = c.vtable[slot.index];
    if (m === undefined || (target !== undefined && m !== target)) return undefined;
    target = m;
  }
  return target;
}

// The layout ids of cls and of the instances converted to it by covariance, directly or through other
// instances
function staticClasses(cls: ClassDesc): Map<string, boolean> {
  const out = new Map<string, boolean>();
  const todo: ClassDesc[] = [cls];
  for (let c = todo.pop(); c !== undefined; c = todo.pop()) {
    if (out.has(c.layout.id)) continue;
    out.set(c.layout.id, true);
    for (const s of c.covariantSources) todo.push(s);
  }
  return out;
}

function derivesFromAny(c: ClassDesc, roots: Map<string, boolean>): boolean {
  for (let d: ClassDesc | undefined = c; d !== undefined; d = d.base) {
    if (roots.has(d.layout.id)) return true;
  }
  return false;
}
