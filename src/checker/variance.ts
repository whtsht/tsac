import { Expr, Method } from "../ast.ts";
import { TStmt, VarSym } from "../tir.ts";
import { classInstanceOf, derivesFrom, findProp, ObjType, Type, typeToString } from "../types.ts";
import { ClassSym, Cx, report } from "./context.ts";
import { isThis } from "./class.ts";
import { layoutOf } from "./resolve.ts";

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

function readable(cx: Cx, t: Type, ids: number[]): boolean {
  for (const m of t) {
    if (m.k === "param" && ids.includes(m.param.id)) continue;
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

function record(cx: Cx, o: ObjType, pos: number, message: string): void {
  if (cx.dry === 0) cx.covariantUses.push({ obj: o, pos: pos, message: message, instance: cx.instance });
}

export function reportCovariantUses(cx: Cx): void {
  const saved = cx.instance;
  for (const u of cx.covariantUses) {
    if (u.obj.covariantSources.length === 0) continue;
    cx.instance = u.instance;
    report(cx, u.pos, u.message);
  }
  cx.instance = saved;
}

export function recordInstanceClasses(cx: Cx): void {
  for (const c of cx.classes.values()) {
    for (const o of convertibleInstanceTypes(cx, c.obj)) {
      const t = cx.classes.get(o.id);
      if (t !== undefined) t.desc.instanceClasses.push(c.desc);
    }
  }
}

function convertibleInstanceTypes(cx: Cx, obj: ObjType): ObjType[] {
  const out: ObjType[] = [];
  const seen = new Map<number, boolean>();
  const todo: ObjType[] = [obj];
  for (let o = todo.pop(); o !== undefined; o = todo.pop()) {
    if (seen.has(o.id)) continue;
    seen.set(o.id, true);
    out.push(o);
    if (o.base !== undefined) todo.push(o.base);
    const g = o.generic === undefined ? undefined : cx.genericClasses.get(o.generic.id);
    if (g === undefined) continue;
    for (const i of g.instances.values()) {
      if (derivesFrom(o, i)) todo.push(i);
    }
  }
  return out;
}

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
