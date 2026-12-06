// Classes: declarations, `new`, and the rules that keep a constructor from reading a property before it
// is assigned.
//
// tsc does not check that a property declared with `declare` is assigned in the constructor, and a
// property read before its assignment is undefined in JavaScript. tsac tracks the properties that are
// definitely assigned on every path through the constructor (in Env.vars, under initKey). A required
// property (one whose type does not accept undefined) must be assigned before it is read and before the
// constructor ends. Until every required property is assigned, `this` may only be used to read and
// write properties: a method called on it, or code that receives it, could read a property that is
// still undefined.

import { ClassDecl, Expr, Param, TypeNode } from "../ast.ts";
import { FuncSym, TExpr, VarSym } from "../tir.ts";
import { findProp, ObjType, Type, UNDEFINED, union } from "../types.ts";
import { acceptsUndefined, checkCallArgs, recordCall } from "./call.ts";
import { Checked, ClassSym, Cx, Env, errorResult, NEVER, report, Scope, unparen } from "./context.ts";
import { invalidateAll } from "./env.ts";
import { isImported, newVarSym } from "./names.ts";
import { layoutOf, resolveType } from "./resolve.ts";

// A function with the given parameters; for a method or a constructor, self is the instance type, the
// type of the first parameter `this`
export function newFuncSym(
  cx: Cx,
  name: string,
  params: Param[],
  ret: TypeNode | undefined,
  cname: string,
  self: Type | undefined,
  pos: number,
): FuncSym {
  const syms: VarSym[] = [];
  const seen: string[] = [];
  let required = 0;
  if (self !== undefined) {
    const sym = newVarSym(cx, "this", true, false, pos);
    sym.declared = self;
    sym.ready = true;
    syms.push(sym);
    required += 1;
  }
  for (const p of params) {
    if (seen.includes(p.name)) report(cx, p.pos, "Duplicate identifier '" + p.name + "'.");
    seen.push(p.name);
    const sym = newVarSym(cx, p.name, false, false, p.pos);
    const declared = resolveType(cx, p.type);
    sym.declared = p.optional ? union(declared, UNDEFINED) : declared;
    sym.ready = true;
    syms.push(sym);
    if (!p.optional) required += 1;
  }
  let out: Type | undefined = undefined;
  if (ret !== undefined && !(ret.kind === "TPrim" && ret.name === "void")) out = resolveType(cx, ret);
  return { name: name, params: syms, required: required, ret: out, cname: cname };
}

// Declares the class c of the current module after its type is resolved; cname prefixes the C names of
// its functions
export function declareClass(cx: Cx, top: Scope, c: ClassDecl, cname: string): void {
  if (top.names.has(c.name)) {
    report(cx, c.pos, "Duplicate identifier '" + c.name + "'.");
    return;
  }
  // registerTypes has reported the error when the type is not this class's
  const entry = cx.mod.types.get(c.name);
  if (entry === undefined || !entry.isClass || entry.decl.pos !== c.pos || entry.type === undefined) return;
  const m = entry.type[0];
  if (m === undefined || m.k !== "obj") return;
  const self: Type = [m];
  const methods = new Map<string, FuncSym>();
  for (const f of c.methods) {
    if (methods.has(f.name) || findProp(m.obj, f.name) !== undefined) {
      report(cx, f.pos, "Duplicate identifier '" + f.name + "'.");
      continue;
    }
    methods.set(
      f.name,
      newFuncSym(cx, c.name + "." + f.name, f.params, f.ret, cname + "_m_" + f.name, self, f.pos),
    );
  }
  const ctor = c.ctor;
  const cls: ClassSym = {
    name: c.name,
    obj: m.obj,
    decl: c,
    ctor: ctor === undefined
      ? undefined
      : newFuncSym(cx, "new " + c.name, ctor.params, undefined, cname + "_new", self, ctor.pos),
    methods: methods,
    sym: newVarSym(cx, c.name, true, true, c.pos),
  };
  cx.classes.set(m.obj.id, cls);
  top.names.set(c.name, { k: "class", cls: cls });
}

// The class whose instance type is t, if t is one
export function classOf(cx: Cx, t: Type): ClassSym | undefined {
  const m = t[0];
  if (t.length !== 1 || m === undefined || m.k !== "obj" || !m.obj.nominal) return undefined;
  return cx.classes.get(m.obj.id);
}

// The key in Env.vars recorded when property `name` of `this` is definitely assigned in a constructor.
// Calls and property writes do not discard it (see isChangedByCalls and invalidateProperty), since
// properties are never removed.
function initKey(name: string): string {
  return "@" + name;
}

export function isThis(e: Expr): boolean {
  const u = unparen(e);
  return u.kind === "Ident" && u.name === "this";
}

function isRequired(o: ObjType, name: string): boolean {
  const p = findProp(o, name);
  return p !== undefined && !acceptsUndefined(p.type);
}

function isAssigned(env: Env, name: string): boolean {
  return env.dead || env.vars.has(initKey(name));
}

// Records that the constructor has assigned property name of `this`
export function markAssigned(env: Env, name: string): void {
  if (!env.dead) env.vars.set(initKey(name), NEVER);
}

// The first required property of the class that is not definitely assigned
function unassigned(cls: ClassSym, env: Env): string | undefined {
  for (const p of cls.obj.props) {
    if (!acceptsUndefined(p.type) && !isAssigned(env, p.name)) return p.name;
  }
  return undefined;
}

// A read of property name of `this` (also by a compound assignment or an update) in a constructor
export function checkThisPropRead(cx: Cx, env: Env, name: string, pos: number): void {
  const c = cx.ctor;
  if (c === undefined || !isRequired(c.cls.obj, name) || isAssigned(env, name)) return;
  report(cx, pos, "Property '" + name + "' is used before being assigned.");
}

// A use of `this` other than a property access in a constructor
export function checkThis(cx: Cx, env: Env, pos: number): void {
  const c = cx.ctor;
  if (c === undefined) return;
  const p = unassigned(c.cls, env);
  if (p === undefined) return;
  report(
    cx,
    pos,
    "'this' cannot be used here because property '" + p + "' is not definitely assigned (until every " +
      "property is assigned, tsac allows 'this' only in property reads and writes, so that no other code " +
      "can read a property that is still undefined)",
  );
}

// The end of a constructor, or a return statement in one
export function checkCtorEnd(cx: Cx, env: Env, returnPos: number | undefined): void {
  const c = cx.ctor;
  if (c === undefined) return;
  for (const f of c.cls.decl.fields) {
    if (!isRequired(c.cls.obj, f.name) || isAssigned(env, f.name)) continue;
    if (returnPos === undefined) {
      report(
        cx,
        f.pos,
        "Property '" + f.name + "' has no initializer and is not definitely assigned in the constructor.",
      );
    } else {
      report(
        cx,
        returnPos,
        "property '" + f.name + "' is not definitely assigned when the constructor returns here",
      );
    }
  }
}

// A class declared without a constructor leaves its properties undefined
export function checkNoCtor(cx: Cx, cls: ClassSym): void {
  for (const f of cls.decl.fields) {
    if (!isRequired(cls.obj, f.name)) continue;
    report(
      cx,
      f.pos,
      "Property '" + f.name + "' has no initializer and is not definitely assigned in the constructor.",
    );
  }
}

// `new C(args)`. JavaScript initializes the binding of a class when its declaration runs, so the same
// rules as for a top-level const apply (see checkBinding).
export function checkNewClass(cx: Cx, e: Expr & { kind: "New" }, cls: ClassSym, env: Env): Checked {
  if (e.typeArgs !== undefined) {
    report(cx, e.pos, "Type '" + cls.name + "' is not generic.");
    return errorResult();
  }
  const sym = cls.sym;
  if (!sym.ready && isImported(cx, e.callee)) {
    report(
      cx,
      e.pos,
      "'" + e.callee +
        "' is read before the module that declares it has been evaluated (JavaScript throws a " +
        "ReferenceError; in an import cycle, a module can be evaluated before a module it imports)",
    );
    return errorResult();
  }
  if (!sym.ready) {
    report(cx, e.pos, "Class '" + cls.name + "' used before its declaration.");
    return errorResult();
  }
  if (cx.func !== undefined) {
    const reads = cx.reads.get(cx.func);
    if (reads === undefined) cx.reads.set(cx.func, [sym]);
    else reads.push(sym);
  }
  const ctor = cls.ctor;
  let args: TExpr[] = [];
  if (ctor === undefined) {
    if (e.args.length > 0) {
      report(cx, e.pos, "Expected 0 arguments, but got " + e.args.length + ".");
      return errorResult();
    }
  } else {
    const checked = checkCallArgs(cx, e.args, e.pos, env, ctor.params.slice(1), ctor.required - 1);
    if (checked === undefined) return errorResult();
    args = checked;
    recordCall(cx, ctor, e.pos);
    invalidateAll(cx, env);
  }
  return {
    e: { k: "new", layout: layoutOf(cls.obj), init: ctor, args: args },
    ty: [{ k: "obj", obj: cls.obj }],
    rep: "obj",
  };
}
