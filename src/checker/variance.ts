// Covariance of the instances of generic classes.
//
// An instance type of a generic class is assignable to another instance type of the same class whose
// type arguments are instance types of base classes of its type arguments (see derivesFrom), as tsc
// allows. The instances have the same C representation, and a method call runs the method of the
// object's class, so reads are correct. A value of type `G<T>` may therefore be an instance of `G<S>`
// for a class S derived from T, and code that has such a value must not store a T where the object
// holds an S. tsac ensures this as follows.
//
// - A method of `G<S>` checks at run time that each parameter whose declared type is a type parameter
//   of the class is an instance of S (paramChecks), and a failed check throws a TypeError, as Dart does.
//   tsc accepts the program in that case, so this is a place where tsac's behavior differs from
//   JavaScript.
// - Through a value of type `G<T>` that a value of another instance type is converted to somewhere in
//   the program, a property or a method whose type mentions such a type parameter in other positions,
//   where no run-time check is possible, is rejected (checkCovariantAccess and checkCovariantCall).
//   Within a method or a constructor of the class, `this` is an instance of exactly that class instance, since methods are called through the vtable of the object's class; within a
//   generic method, which is called directly, it is not.

import { Expr, Method } from "../ast.ts";
import { TStmt, VarSym } from "../tir.ts";
import { classInstanceOf, derivesFrom, findProp, ObjType, Type, typeToString } from "../types.ts";
import { ClassSym, Cx, report } from "./context.ts";
import { isThis } from "./class.ts";
import { layoutOf } from "./resolve.ts";

// The ids of the type parameters of the generic class of o whose type arguments in o are instance types
// of classes; a value of type o may be an instance of the generic class for classes derived from them
export function narrowableParams(cx: Cx, o: ObjType): number[] {
  const out: number[] = [];
  const g = o.generic === undefined ? undefined : cx.classes.get(o.generic.id);
  if (g === undefined) return out;
  for (let i = 0; i < g.typeParams.length; i++) {
    const p = g.typeParams[i];
    const a = o.typeArgs[i];
    if (p !== undefined && a !== undefined && classInstanceOf(a) !== undefined) out.push(p.id);
  }
  return out;
}

// Whether t mentions one of the type parameters ids; seen holds the object types being visited
function mentions(t: Type, ids: number[], seen: number[]): boolean {
  for (const m of t) {
    if (m.k === "param" && ids.includes(m.param.id)) return true;
    if (m.k === "arr" && mentions(m.elem, ids, seen)) return true;
    if (m.k === "map" && (mentions(m.key, ids, seen) || mentions(m.value, ids, seen))) return true;
    if (m.k === "fn") {
      if (m.ret !== undefined && mentions(m.ret, ids, seen)) return true;
      for (const p of m.params) {
        if (mentions(p.type, ids, seen)) return true;
      }
    }
    if (m.k === "obj" && !seen.includes(m.obj.id)) {
      seen.push(m.obj.id);
      for (const a of m.obj.typeArgs) {
        if (mentions(a, ids, seen)) return true;
      }
      for (const p of m.obj.props) {
        if (mentions(p.type, ids, seen)) return true;
      }
    }
  }
  return false;
}

// Whether a value of type t (with the type parameters ids standing for instance types of classes) may
// be read as a value of t with those parameters standing for base classes of them
function readable(cx: Cx, t: Type, ids: number[]): boolean {
  for (const m of t) {
    if (m.k === "param" && ids.includes(m.param.id)) continue;
    // The own instance type of a generic class, which its declaration refers to with its type parameters
    if (m.k === "obj" && cx.genericClasses.has(m.obj.id)) continue;
    if (m.k === "obj" && m.obj.generic !== undefined) {
      for (const a of m.obj.typeArgs) {
        if (!mentions(a, ids, []) || isParamIn(a, ids)) continue;
        if (classInstanceOf(a) === undefined || !readable(cx, a, ids)) return false;
      }
      continue;
    }
    if (mentions([m], ids, [])) return false;
  }
  return true;
}

// Whether a parameter of type t may receive a value of t with the type parameters ids standing for base
// classes of what they stand for in the method's class. A parameter of one of these type parameters
// alone is checked by the method (paramChecks).
function passable(cx: Cx, t: Type, ids: number[]): boolean {
  if (isParamIn(t, ids)) return true;
  for (const m of t) {
    if (m.k === "fn") {
      for (const p of m.params) {
        if (!readable(cx, p.type, ids)) return false;
      }
      if (m.ret !== undefined && mentions(m.ret, ids, [])) return false;
    } else if (mentions([m], ids, [])) {
      return false;
    }
  }
  return true;
}

function isParamIn(t: Type, ids: number[]): boolean {
  const m = t[0];
  return t.length === 1 && m !== undefined && m.k === "param" && ids.includes(m.param.id);
}

// Records the access to property name through object, whose type has the members objs, when its type
// does not allow it (see the comment at the top). write tells whether the property is assigned.
export function checkCovariantAccess(
  cx: Cx,
  object: Expr,
  objs: ObjType[],
  name: string,
  write: boolean,
  pos: number,
): void {
  if (cx.exactThis && isThis(object)) return;
  for (const o of objs) {
    const ids = narrowableParams(cx, o);
    const p = o.generic === undefined ? undefined : findProp(o.generic, name);
    if (ids.length === 0 || p === undefined) continue;
    if (write ? !mentions(p.type, ids, []) : readable(cx, p.type, ids)) continue;
    record(
      cx,
      o,
      pos,
      "property '" + name + "' cannot be " + (write ? "assigned" : "read") + " through a value of type '" +
        typeToString([{ k: "obj", obj: o }]) + "' outside the methods of its class: the value may be an " +
        "instance for classes derived from the type arguments, and the property's type would not hold then",
    );
  }
}

// Records the call of method name, found in class cls, through object when the method's type does not
// allow it (see the comment at the top)
export function checkCovariantCall(cx: Cx, object: Expr, cls: ClassSym, name: string, pos: number): void {
  if (cx.exactThis && isThis(object)) return;
  let c: ClassSym | undefined = cls;
  while (c !== undefined && !c.methods.has(name)) c = c.base;
  const g = c === undefined ? undefined : c.generic;
  const gf = g === undefined ? undefined : g.methods.get(name);
  if (c === undefined || gf === undefined) return;
  const ids = narrowableParams(cx, c.obj);
  if (ids.length === 0) return;
  let ok = gf.ret === undefined || readable(cx, gf.ret, ids);
  for (const p of gf.params.slice(1)) {
    if (!passable(cx, p.declared, ids)) ok = false;
  }
  if (ok) return;
  record(
    cx,
    c.obj,
    pos,
    "method '" + name + "' cannot be called through a value of type '" +
      typeToString([{ k: "obj", obj: c.obj }]) +
      "' outside the methods of its class: the value may be an instance for classes derived from the type " +
      "arguments, and the method's parameter or return types would not hold then",
  );
}

// Whether a value of another instance type is converted to o is known only after every body is checked
function record(cx: Cx, o: ObjType, pos: number, message: string): void {
  if (cx.dry === 0) cx.covariantUses.push({ obj: o, pos: pos, message: message, instance: cx.instance });
}

// Reports the recorded accesses through the instance types that values of other instance types are
// converted to
export function reportCovariantUses(cx: Cx): void {
  const saved = cx.instance;
  for (const u of cx.covariantUses) {
    if (u.obj.covariantSources.length === 0) continue;
    cx.instance = u.instance;
    report(cx, u.pos, u.message);
  }
  cx.instance = saved;
}

// Records, for the optimizer (see src/opt/devirt.ts), each class whose instances a value of the instance
// type of another class can hold: a class from whose instance type a chain of steps leads to it, each
// step going to a base class or to another instance type of the same generic class that accepts it by
// covariance. The chains go through every instance type, with a class or not, and do not depend on the
// conversions that the checker has found, because a property read through a covariant instance gives a
// value of another instance type without one.
export function recordCovariantSources(cx: Cx): void {
  const types: ObjType[] = [];
  for (const g of cx.genericClasses.values()) {
    for (const o of g.instances.values()) types.push(o);
  }
  for (const c of cx.classes.values()) {
    const reached = new Map<number, ObjType>();
    const todo: ObjType[] = [c.obj];
    for (let x = todo.pop(); x !== undefined; x = todo.pop()) {
      for (const u of types) {
        if (!reached.has(u.id) && u !== c.obj && derivesFrom(x, u)) {
          reached.set(u.id, u);
          todo.push(u);
        }
      }
    }
    for (const id of reached.keys()) {
      const t = cx.classes.get(id);
      if (t !== undefined) t.desc.covariantSources.push(c.desc);
    }
  }
}

// The statements that start method f of the class instance cls, whose function has the parameters
// params (after `this`): for each parameter declared with a type parameter of the class that stands for
// a derived class, a check that the argument is an instance of that class
export function paramChecks(cx: Cx, cls: ClassSym, f: Method, params: VarSym[]): TStmt[] {
  const out: TStmt[] = [];
  const g = cls.generic;
  if (g === undefined) return out;
  for (let i = 0; i < f.params.length; i++) {
    const p = f.params[i];
    const sym = params[i];
    if (p === undefined || sym === undefined || p.optional) continue;
    const t = p.type;
    if (t.kind !== "TRef" || t.qualifier !== undefined || t.args !== undefined) continue;
    let arg: Type | undefined = undefined;
    for (let j = 0; j < g.typeParams.length; j++) {
      const tp = g.typeParams[j];
      if (tp !== undefined && tp.name === t.name) arg = cls.obj.typeArgs[j];
    }
    const o = arg === undefined ? undefined : classInstanceOf(arg);
    if (arg === undefined || o === undefined || o.base === undefined) continue;
    out.push({
      k: "expr",
      e: {
        k: "assign",
        target: { k: "var", sym: sym },
        value: {
          k: "cast",
          e: { k: "var", sym: sym },
          tags: [5],
          arrType: undefined,
          cls: layoutOf(cx, o).cls,
          target: typeToString(arg),
        },
      },
    });
  }
  return out;
}
