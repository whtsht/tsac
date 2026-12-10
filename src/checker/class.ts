// Classes: declarations, `new`, calls of static methods, and the rules that keep a constructor from
// reading a property before it is assigned.
//
// tsc does not check that a property declared with `declare` is assigned in the constructor, and a
// property read before its assignment is undefined in JavaScript. tsac tracks the properties that are
// definitely assigned on every path through the constructor (in Env.vars, under initKey). A required
// property (one whose type does not accept undefined) must be assigned before it is read and before the
// constructor ends. Until every required property is assigned, `this` may only be used to read and
// write properties: a method called on it, or code that receives it, could read a property that is
// still undefined. The exception is a call `this.m(...)` of a method that cannot read a property
// (callableBeforeInit).
//
// A derived class calls the constructor of its base class with `super(...)`, which tsac accepts only as
// a statement at the top level of the constructor, so that it runs exactly once on every path that
// reaches the end of the constructor. The properties of the base class are assigned when it returns.
// The constructor of a base class does not know the properties of the classes derived from it, so when
// it lets `this` escape (see ClassSym.escape), the derived classes may only declare properties that
// accept undefined and that JavaScript does not reset when super returns (checkBaseEscape).

import { ClassDecl, Expr, Method, Param, Stmt, TypeNode } from "../ast.ts";
import { ClassDesc, FuncSym, repOfType, TExpr, VarSym } from "../tir.ts";
import { findProp, ObjType, STRING, Type, typeEquals, typeToString, UNDEFINED, union } from "../types.ts";
import {
  acceptsUndefined,
  checkCallArgs,
  checkGenericCall,
  inferCall,
  notEvaluatedMessage,
  recordCall,
  recordRead,
} from "./call.ts";
import {
  Checked,
  ClassSym,
  Cx,
  Env,
  errorResult,
  GenericSrc,
  ModuleScope,
  NEVER,
  report,
  Scope,
  unparen,
} from "./context.ts";
import { invalidateCall } from "./env.ts";
import { paramChecks } from "./variance.ts";
import { checkBinding } from "./expr.ts";
import { isImported, lookup, namespaceMember, newVarSym } from "./names.ts";
import {
  declareTypeParams,
  layoutOf,
  mentionsParam,
  newLayout,
  resolveType,
  substitute,
  typeKey,
  typeParamScope,
} from "./resolve.ts";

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
  return {
    name: name,
    params: syms,
    required: required,
    ret: out,
    cname: cname,
    vslot: undefined,
    typeParams: [],
    env: undefined,
  };
}

// The instance type of class c of the current module, once its type is resolved
function instanceType(cx: Cx, c: ClassDecl): ObjType | undefined {
  // registerTypes has reported the error when the type is not this class's
  const entry = cx.mod.types.get(c.name);
  if (entry === undefined || !entry.isClass || entry.decl.pos !== c.pos || entry.type === undefined) {
    return undefined;
  }
  const m = entry.type[0];
  if (m === undefined || m.k !== "obj") return undefined;
  return m.obj;
}

// Whether the base class of class c of the current module, if it has one, is declared, so that c can
// be declared
export function baseDeclared(cx: Cx, c: ClassDecl): boolean {
  const o = instanceType(cx, c);
  if (o === undefined || o.base === undefined) return true;
  return classSymOf(cx, o.base) !== undefined;
}

// The class whose instance type is o. The class of an instance type of a generic class is created when
// it is first needed, once the generic class is declared.
export function classSymOf(cx: Cx, o: ObjType): ClassSym | undefined {
  const known = cx.classes.get(o.id);
  if (known !== undefined) return known;
  const g = o.generic === undefined ? undefined : cx.classes.get(o.generic.id);
  if (g === undefined) return undefined;
  return declareInstance(cx, g, o);
}

// The class of the instance type obj of the generic class g: the methods and the constructor of g with
// their types resolved with the type parameters of g standing for the type arguments of obj. Its
// functions share the C names of those of g, whose bodies are checked for every type argument.
//
// An instance whose type arguments have type parameters is used only in generic code, which is not
// emitted, so its functions share the C names of those of g. The other instances have their own C
// functions, whose bodies are checked with the type parameters standing for the type arguments, and
// their own layouts and vtables.
function declareInstance(cx: Cx, g: ClassSym, obj: ObjType): ClassSym {
  const savedMod = cx.mod;
  const savedParams = cx.typeParams;
  cx.mod = g.mod;
  const bindings = new Map<string, Type>();
  let concrete = true;
  for (let i = 0; i < g.typeParams.length; i++) {
    const p = g.typeParams[i];
    const a = obj.typeArgs[i];
    if (p === undefined || a === undefined) continue;
    bindings.set(p.name, a);
    if (mentionsParam(a)) concrete = false;
  }
  const prefix = concrete ? g.cname + "_" + mangle(obj.typeArgs) : g.cname;
  cx.typeParams = bindings;
  const self: Type = [{ k: "obj", obj: obj }];
  const base = obj.base === undefined ? undefined : classSymOf(cx, obj.base);
  const methods = new Map<string, FuncSym>();
  let vtable: FuncSym[] = base === undefined ? [] : base.desc.vtable.slice();
  for (const f of g.decl.methods) {
    const gf = g.methods.get(f.name);
    if (gf === undefined) continue;
    const own = declareTypeParams(cx, f.typeParams, bindings);
    const fn = newFuncSym(cx, gf.name, f.params, f.ret, prefix + "_m_" + f.name, self, f.pos);
    cx.typeParams = bindings;
    fn.typeParams = own;
    methods.set(f.name, fn);
    if (!concrete) {
      fn.vslot = gf.vslot;
      continue;
    }
    if (own.length > 0) {
      cx.generics.set(fn.cname, genericSrc(f, bindings, g.mod, self));
      continue;
    }
    const slot = gf.vslot;
    if (slot === undefined) continue;
    const overridden = slot.root === gf || base === undefined ? undefined : findMethod(base, f.name);
    const root = overridden === undefined || overridden.vslot === undefined ? fn : overridden.vslot.root;
    fn.vslot = { index: slot.index, root: root };
    if (slot.index === vtable.length) vtable.push(fn);
    else {
      const next: FuncSym[] = [];
      for (const v of vtable) next.push(next.length === slot.index ? fn : v);
      vtable = next;
    }
    if (overridden !== undefined) addCall(cx, overridden.cname, fn.cname);
  }
  const decl = g.decl.ctor;
  const gc = g.ctor;
  const ctor = decl === undefined || gc === undefined
    ? undefined
    : newFuncSym(cx, gc.name, decl.params, undefined, prefix + "_new", self, decl.pos);
  let desc = g.desc;
  if (concrete) {
    const layout = newLayout(obj, "class " + typeToString(self) + " #" + obj.id + " ");
    desc = {
      name: g.name,
      base: base === undefined ? undefined : base.desc,
      layout: layout,
      vtable: vtable,
      toString: ownToString(methods, base),
    };
    layout.cls = desc;
  }
  const cls: ClassSym = {
    name: g.name,
    obj: obj,
    decl: g.decl,
    base: base,
    ctor: ctor,
    init: ctor !== undefined ? ctor : base === undefined ? undefined : base.init,
    methods: methods,
    statics: g.statics,
    staticProps: g.staticProps,
    desc: desc,
    sym: g.sym,
    escape: undefined,
    typeParams: [],
    mod: g.mod,
    generic: g,
    cname: prefix,
  };
  cx.classes.set(obj.id, cls);
  if (concrete) {
    const name = typeToString(self);
    if (ctor !== undefined && decl !== undefined) {
      cx.instanceBodies.push({
        fn: ctor,
        body: decl.body,
        pos: decl.pos,
        bindings: bindings,
        mod: g.mod,
        ctor: cls,
        name: name,
        checks: [],
      });
    }
    for (const f of g.decl.methods) {
      const fn = methods.get(f.name);
      if (fn === undefined || fn.typeParams.length > 0) continue;
      cx.instanceBodies.push({
        fn: fn,
        body: f.body,
        pos: f.pos,
        bindings: bindings,
        mod: g.mod,
        ctor: undefined,
        name: name,
        checks: paramChecks(cx, cls, f, fn.params.slice(1)),
      });
    }
  }
  cx.mod = savedMod;
  cx.typeParams = savedParams;
  return cls;
}

// The declaration of a generic function or method, which instantiateFn instantiates
export function genericSrc(
  f: Method,
  bindings: Map<string, Type>,
  mod: ModuleScope,
  self: Type | undefined,
): GenericSrc {
  return { params: f.params, ret: f.ret, body: f.body, pos: f.pos, bindings: bindings, mod: mod, self: self };
}

// The instance of the generic function or method fn for the type arguments in map (by the ids of the
// type parameters of fn), none of which has type parameters. The body of a new instance is checked later.
export function instantiateFn(cx: Cx, fn: FuncSym, map: Map<number, Type>): FuncSym | undefined {
  const args: Type[] = [];
  const keys: string[] = [];
  for (const tp of fn.typeParams) {
    const a = map.get(tp.id);
    if (a === undefined) return undefined;
    args.push(a);
    keys.push(typeKey(a));
  }
  const key = fn.cname + "<" + keys.join(",") + ">";
  const known = cx.fnInstances.get(key);
  if (known !== undefined) return known;
  const src = cx.generics.get(fn.cname);
  if (src === undefined) return undefined;
  const bindings = new Map<string, Type>(src.bindings);
  for (let i = 0; i < fn.typeParams.length; i++) {
    const tp = fn.typeParams[i];
    const a = args[i];
    if (tp !== undefined && a !== undefined) bindings.set(tp.name, a);
  }
  const savedMod = cx.mod;
  const savedParams = cx.typeParams;
  cx.mod = src.mod;
  cx.typeParams = bindings;
  const inst = newFuncSym(cx, fn.name, src.params, src.ret, fn.cname + "_" + mangle(args), src.self, src.pos);
  cx.mod = savedMod;
  cx.typeParams = savedParams;
  cx.fnInstances.set(key, inst);
  const names: string[] = [];
  for (const a of args) names.push(typeToString(a));
  cx.instanceBodies.push({
    fn: inst,
    body: src.body,
    pos: src.pos,
    bindings: bindings,
    mod: src.mod,
    ctor: undefined,
    name: fn.name + "<" + names.join(", ") + ">",
    checks: [],
  });
  return inst;
}

// A part of a C name that differs for type arguments with different names; characters other than
// letters and digits are written as _ and their character codes
// shortcut: classes of the same name in different modules give the same C names, which the C compiler
// rejects as redefinitions; include the module of a class when a program needs both.
function mangle(args: Type[]): string {
  const names: string[] = [];
  for (const a of args) names.push(typeToString(a));
  const s = names.join(",");
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    // a-z, A-Z and 0-9
    if ((c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57)) out += s.slice(i, i + 1);
    else out += "_" + c + "_";
  }
  return out;
}

function addCall(cx: Cx, from: string, to: string): void {
  const calls = cx.calls.get(from);
  if (calls === undefined) cx.calls.set(from, [to]);
  else calls.push(to);
}

// Declares the class c of the current module after its type and its base class are resolved; cname
// prefixes the C names of its functions
export function declareClass(cx: Cx, top: Scope, c: ClassDecl, cname: string): void {
  if (top.names.has(c.name)) {
    report(cx, c.pos, "Duplicate identifier '" + c.name + "'.");
    return;
  }
  const obj = instanceType(cx, c);
  const entry = cx.mod.types.get(c.name);
  if (obj === undefined || entry === undefined) return;
  const classParams = entry.params;
  const classScope = typeParamScope(classParams);
  cx.typeParams = classScope;
  const self: Type = [{ k: "obj", obj: obj }];
  const base = obj.base === undefined ? undefined : classSymOf(cx, obj.base);
  // The base class is not declared when its module comes later in an import cycle, or when its
  // declaration has an error that is reported
  const b = c.base;
  if (obj.base !== undefined && base === undefined && b !== undefined && cx.mod.imports.has(b.name)) {
    report(cx, b.pos, notEvaluatedMessage(b.name));
  }
  for (const f of c.fields) {
    if (base !== undefined && findMethod(base, f.name) !== undefined) {
      report(
        cx,
        f.pos,
        "Class '" + c.name + "' defines instance member property '" + f.name + "', but extended class '" +
          base.name + "' defines it as instance member function.",
      );
    }
  }
  let vtable: FuncSym[] = [];
  if (base !== undefined) vtable = base.desc.vtable.slice();
  const methods = new Map<string, FuncSym>();
  for (const f of c.methods) {
    if (methods.has(f.name) || findProp(obj, f.name) !== undefined) {
      report(cx, f.pos, "Duplicate identifier '" + f.name + "'.");
      continue;
    }
    const own = declareTypeParams(cx, f.typeParams, classScope);
    const fn = newFuncSym(cx, c.name + "." + f.name, f.params, f.ret, cname + "_m_" + f.name, self, f.pos);
    cx.typeParams = classScope;
    fn.typeParams = own;
    methods.set(f.name, fn);
    const overridden = base === undefined ? undefined : findMethod(base, f.name);
    // Every class inherits toString from Object.prototype, so tsc requires `override` on it in a derived class
    const isToString = f.name === "toString";
    checkOverrideModifier(cx, c, f, base, overridden !== undefined || (isToString && base !== undefined));
    if (isToString) checkToString(cx, fn, own.length, f.pos);
    if (f.name === "valueOf") {
      report(
        cx,
        f.pos,
        "a method named 'valueOf' is not supported (JavaScript calls it when it converts an instance to a " +
          "primitive value)",
      );
    }
    // A generic method is called directly by its instances, so it has no vtable slot
    if (own.length > 0 || (overridden !== undefined && overridden.typeParams.length > 0)) {
      if (overridden !== undefined) {
        report(cx, f.pos, "overriding a generic method or with a generic method is not supported yet");
      }
      cx.generics.set(fn.cname, genericSrc(f, classScope, cx.mod, self));
      continue;
    }
    const slot = overridden === undefined ? undefined : overridden.vslot;
    if (overridden === undefined || slot === undefined) {
      fn.vslot = { index: vtable.length, root: fn };
      vtable.push(fn);
      continue;
    }
    checkOverride(cx, fn, overridden, 1, f.pos);
    fn.vslot = { index: slot.index, root: slot.root };
    const next: FuncSym[] = [];
    for (const g of vtable) next.push(next.length === slot.index ? fn : g);
    vtable = next;
    // A call of the overridden method can run this one (see checkTopLevelCalls)
    addCall(cx, overridden.cname, fn.cname);
  }
  const statics = new Map<string, FuncSym>();
  for (const f of c.statics) {
    if (statics.has(f.name)) {
      report(cx, f.pos, "Duplicate identifier '" + f.name + "'.");
      continue;
    }
    if (f.name === "prototype") {
      report(
        cx,
        f.pos,
        "Static property 'prototype' conflicts with built-in property 'Function.prototype' of constructor " +
          "function '" + c.name + "'.",
      );
      continue;
    }
    // Static members cannot refer to the type parameters of their class
    const own = declareTypeParams(cx, f.typeParams, new Map());
    const fn = newFuncSym(
      cx,
      c.name + "." + f.name,
      f.params,
      f.ret,
      cname + "_s_" + f.name,
      undefined,
      f.pos,
    );
    cx.typeParams = classScope;
    fn.typeParams = own;
    statics.set(f.name, fn);
    if (own.length > 0) cx.generics.set(fn.cname, genericSrc(f, new Map(), cx.mod, undefined));
    const hidden = base === undefined ? undefined : findStatic(base, f.name);
    checkOverrideModifier(cx, c, f, base, hidden !== undefined);
    if (hidden !== undefined) checkOverride(cx, fn, hidden, 0, f.pos);
  }
  const staticProps = new Map<string, VarSym>();
  for (const p of c.staticProps) {
    if (statics.has(p.name) || staticProps.has(p.name)) {
      report(cx, p.pos, "Duplicate identifier '" + p.name + "'.");
      continue;
    }
    const sym = newVarSym(cx, c.name + "." + p.name, true, true, p.pos);
    sym.cname = "v_" + c.name + "_" + p.name + "_" + sym.id;
    staticProps.set(p.name, sym);
  }
  const layout = newLayout(obj, "class " + c.name + " #" + obj.id + " ");
  const desc: ClassDesc = {
    name: c.name,
    base: base === undefined ? undefined : base.desc,
    layout: layout,
    vtable: vtable,
    toString: ownToString(methods, base),
  };
  layout.cls = desc;
  const decl = c.ctor;
  const ctor = decl === undefined
    ? undefined
    : newFuncSym(cx, "new " + c.name, decl.params, undefined, cname + "_new", self, decl.pos);
  const cls: ClassSym = {
    name: c.name,
    obj: obj,
    decl: c,
    base: base,
    ctor: ctor,
    init: ctor !== undefined ? ctor : base === undefined ? undefined : base.init,
    methods: methods,
    statics: statics,
    staticProps: staticProps,
    desc: desc,
    sym: newVarSym(cx, c.name, true, true, c.pos),
    escape: undefined,
    typeParams: classParams,
    mod: cx.mod,
    generic: undefined,
    cname: cname,
  };
  cx.typeParams = new Map();
  cx.classes.set(obj.id, cls);
  top.names.set(c.name, { k: "class", cls: cls });
}

// Converting an instance to a string calls its toString method (see ClassDesc.toString), which must
// therefore take no arguments and return a string
function checkToString(cx: Cx, fn: FuncSym, typeParams: number, pos: number): void {
  const r = fn.ret;
  if (fn.params.length === 1 && typeParams === 0 && r !== undefined && typeEquals(r, STRING)) return;
  report(
    cx,
    pos,
    "method 'toString' must take no parameters and return 'string' (converting an instance to a string " +
      "calls it)",
  );
}

// The toString methods that converting a value of type t, whose members are instances of classes, can
// run: those that its classes inherit and those of the classes derived from them. For an instance of a
// generic class, these are the methods of the generic class, whose writes and reads cover those of
// their instances.
export function toStringsOf(cx: Cx, t: Type): FuncSym[] {
  const found = new Map<string, FuncSym>();
  for (const m of t) {
    if (m.k !== "obj") continue;
    const cls = classSymOf(cx, m.obj);
    let b: ClassSym | undefined = cls;
    while (b !== undefined) {
      const f = (b.generic === undefined ? b : b.generic).methods.get("toString");
      if (f !== undefined) found.set(f.cname, f);
      b = b.base;
    }
    if (cls === undefined) continue;
    for (const d of cx.classes.values()) {
      const f = d.methods.get("toString");
      if (d.generic === undefined && f !== undefined && isDerived(d, cls)) found.set(f.cname, f);
    }
  }
  const out: FuncSym[] = [];
  for (const f of found.values()) out.push(f);
  return out;
}

// The toString method that the instances of a class with the given methods and base class run
function ownToString(methods: Map<string, FuncSym>, base: ClassSym | undefined): FuncSym | undefined {
  const own = methods.get("toString");
  if (own !== undefined && own.typeParams.length === 0) return own;
  return base === undefined ? undefined : base.desc.toString;
}

// tsc's checks of the `override` modifier with noImplicitOverride, which Deno enables
function checkOverrideModifier(
  cx: Cx,
  c: ClassDecl,
  f: Method,
  base: ClassSym | undefined,
  overrides: boolean,
): void {
  if (f.override && c.base === undefined) {
    report(
      cx,
      f.pos,
      "This member cannot have an 'override' modifier because its containing class '" + c.name +
        "' does not extend another class.",
    );
  } else if (f.override && !overrides && base !== undefined) {
    report(
      cx,
      f.pos,
      "This member cannot have an 'override' modifier because it is not declared in the base class '" +
        base.name + "'.",
    );
  } else if (!f.override && overrides && base !== undefined) {
    report(
      cx,
      f.pos,
      "This member must have an 'override' modifier because it overrides a member in the base class '" +
        base.name + "'.",
    );
  }
}

// A method that overrides another must have the parameter types and the return type of the overridden
// method, and may declare fewer parameters. tsc relates the types of the two methods by assignability;
// tsac requires identical types so that both methods take the same C parameters. The same rule applies
// to a static method that hides a static method of a base class. The parameters before first (`this` of
// an instance method, whose type is the class) are not compared.
function checkOverride(cx: Cx, fn: FuncSym, overridden: FuncSym, first: number, pos: number): void {
  let same = fn.params.length <= overridden.params.length;
  for (let i = first; same && i < fn.params.length; i++) {
    const p = fn.params[i];
    const q = overridden.params[i];
    if (p === undefined || q === undefined || !typeEquals(p.declared, q.declared)) same = false;
  }
  const r = fn.ret;
  const s = overridden.ret;
  if (r === undefined || s === undefined) {
    if (r !== s) same = false;
  } else if (!typeEquals(r, s)) same = false;
  if (same) return;
  report(
    cx,
    pos,
    "method '" + fn.name + "' must have the parameter types and the return type of the method '" +
      overridden.name + "' that it overrides, and may declare fewer parameters (tsac does not support " +
      "overriding methods with other types yet)",
  );
}

// The static method name of class cls, declared in the class or inherited from a base class
function findStatic(cls: ClassSym, name: string): FuncSym | undefined {
  let c: ClassSym | undefined = cls;
  while (c !== undefined) {
    const fn = c.statics.get(name);
    if (fn !== undefined) return fn;
    c = c.base;
  }
  return undefined;
}

// The method name of class cls, declared in the class or inherited from a base class
export function findMethod(cls: ClassSym, name: string): FuncSym | undefined {
  let c: ClassSym | undefined = cls;
  while (c !== undefined) {
    const fn = c.methods.get(name);
    if (fn !== undefined) return fn;
    c = c.base;
  }
  return undefined;
}

// The class whose instance type is t, if t is one
export function classOf(cx: Cx, t: Type): ClassSym | undefined {
  const m = t[0];
  if (t.length !== 1 || m === undefined || m.k !== "obj" || !m.obj.nominal) return undefined;
  return classSymOf(cx, m.obj);
}

// The key in Env.vars recorded when property `name` of `this` is definitely assigned in a constructor.
// Calls and property writes do not discard it (see isChangedByCalls and invalidateProperty), since
// properties are never removed.
function initKey(name: string): string {
  return "@" + name;
}

// The key in Env.vars recorded when the constructor of a derived class has called super. A property
// name is an identifier, so no initKey is equal to it.
const SUPER_KEY = "@super()";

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
  if (c === undefined || !isRequired(c.obj, name) || isAssigned(env, name)) return;
  report(cx, pos, "Property '" + name + "' is used before being assigned.");
}

// Any use of `this` in a constructor. JavaScript throws a ReferenceError when the constructor of a
// derived class uses `this` before it calls super. Returns false when the use is reported.
export function checkThisReady(cx: Cx, env: Env, pos: number): boolean {
  const c = cx.ctor;
  if (c === undefined || c.decl.base === undefined || env.dead || env.vars.has(SUPER_KEY)) return true;
  report(cx, pos, "'super' must be called before accessing 'this' in the constructor of a derived class.");
  return false;
}

// Whether the constructor of cls may call method name on `this` before every property is assigned. The
// method that runs must use `this` only as the object of a property assignment `this.p = value`, so that
// it neither reads a property nor lets other code see the instance. The method that runs can be one that
// overrides it in a class derived from cls, so a method that a derived class overrides is not accepted.
// Assignments in the method do not count as assignments of the constructor.
export function callableBeforeInit(cx: Cx, cls: ClassSym, name: string): boolean {
  let owner: ClassSym | undefined = cls;
  while (owner !== undefined && !owner.methods.has(name)) owner = owner.base;
  if (owner === undefined) return false;
  for (const d of cx.classes.values()) {
    if (d !== owner && d.methods.has(name) && isDerived(d, cls)) return false;
  }
  for (const m of owner.decl.methods) {
    if (m.name === name) return !stmtsUseThis(m.body);
  }
  return false;
}

// Whether d is cls or a class derived from it
function isDerived(d: ClassSym, cls: ClassSym): boolean {
  let c: ClassSym | undefined = d;
  while (c !== undefined) {
    // An instance of a generic class has the methods that the generic class declares
    if (c.decl === cls.decl) return true;
    c = c.base;
  }
  return false;
}

// Whether `this` occurs in stmts other than as the object of a property assignment `this.p = value`. A
// nested function or class declaration counts as a use.
function stmtsUseThis(stmts: Stmt[]): boolean {
  for (const s of stmts) {
    if (stmtUsesThis(s)) return true;
  }
  return false;
}

function stmtUsesThis(s: Stmt): boolean {
  switch (s.kind) {
    case "VarDecl":
      return s.init !== undefined && exprUsesThis(s.init);
    case "FuncDecl":
    case "ClassDecl":
      return true;
    case "TypeDecl":
    case "Break":
    case "Continue":
    case "Empty":
      return false;
    case "ExprStmt":
      return exprUsesThis(s.expr);
    case "If":
      return exprUsesThis(s.cond) || stmtUsesThis(s.then) || (s.else !== undefined && stmtUsesThis(s.else));
    case "While":
      return exprUsesThis(s.cond) || stmtUsesThis(s.body);
    case "DoWhile":
      return exprUsesThis(s.cond) || stmtUsesThis(s.body);
    case "For": {
      const init = s.init;
      if (init !== undefined && (init.kind === "VarDecl" ? stmtUsesThis(init) : exprUsesThis(init))) {
        return true;
      }
      if (s.cond !== undefined && exprUsesThis(s.cond)) return true;
      if (s.update !== undefined && exprUsesThis(s.update)) return true;
      return stmtUsesThis(s.body);
    }
    case "ForOf":
      return exprUsesThis(s.iter) || stmtUsesThis(s.body);
    case "Return":
      return s.value !== undefined && exprUsesThis(s.value);
    case "Throw":
      return exprUsesThis(s.value);
    case "Block":
      return stmtsUseThis(s.body);
    case "Switch":
      if (exprUsesThis(s.disc)) return true;
      for (const c of s.clauses) {
        if ((c.test !== undefined && exprUsesThis(c.test)) || stmtsUseThis(c.body)) return true;
      }
      return false;
  }
}

function exprsUseThis(es: Expr[]): boolean {
  for (const e of es) {
    if (exprUsesThis(e)) return true;
  }
  return false;
}

function exprUsesThis(e: Expr): boolean {
  switch (e.kind) {
    case "Num":
    case "Null":
    case "Str":
    case "Bool":
      return false;
    case "Ident":
      return e.name === "this";
    case "Paren":
      return exprUsesThis(e.expr);
    case "ArrayLit":
      return exprsUseThis(e.elems);
    case "ObjectLit":
      for (const p of e.props) {
        if (exprUsesThis(p.value)) return true;
      }
      return false;
    case "Unary":
      return exprUsesThis(e.operand);
    case "Update":
      return exprUsesThis(e.target);
    case "Binary":
      return exprUsesThis(e.left) || exprUsesThis(e.right);
    case "Assign": {
      const t = e.target;
      if (e.op === "=" && t.kind === "Member" && isThis(t.object)) return exprUsesThis(e.value);
      return exprUsesThis(t) || exprUsesThis(e.value);
    }
    case "Call":
      return exprUsesThis(e.callee) || exprsUseThis(e.args);
    case "New":
      return exprsUseThis(e.args);
    case "Member":
      return exprUsesThis(e.object);
    case "Index":
      return exprUsesThis(e.object) || exprUsesThis(e.index);
    case "As":
      return exprUsesThis(e.expr);
    case "Cond":
      return exprUsesThis(e.cond) || exprUsesThis(e.then) || exprUsesThis(e.else);
    case "Arrow": {
      const body = e.body;
      const value = e.expr;
      if (body !== undefined && stmtsUseThis(body)) return true;
      return value !== undefined && exprUsesThis(value);
    }
  }
}

// A use of `this` other than a property access in a constructor
export function checkThis(cx: Cx, env: Env, pos: number): void {
  const c = cx.ctor;
  if (c === undefined || !checkThisReady(cx, env, pos)) return;
  if (c.escape === undefined) c.escape = pos;
  const p = unassigned(c, env);
  if (p === undefined) return;
  report(
    cx,
    pos,
    "'this' cannot be used here because property '" + p + "' is not definitely assigned (until every " +
      "property is assigned, tsac allows 'this' only in property reads and writes and in calls of methods " +
      "that use 'this' only to assign its properties and that no derived class overrides, so that no other " +
      "code can read a property that is still undefined)",
  );
}

// The end of a constructor, or a return statement in one. A constructor of a derived class without a
// call of super is reported by checkBody.
export function checkCtorEnd(cx: Cx, env: Env, returnPos: number | undefined): void {
  const c = cx.ctor;
  if (c === undefined) return;
  if (returnPos !== undefined && c.decl.base !== undefined && !env.dead && !env.vars.has(SUPER_KEY)) {
    report(
      cx,
      returnPos,
      "the constructor of a derived class must call 'super' before it returns (JavaScript throws a " +
        "ReferenceError)",
    );
    return;
  }
  for (const f of c.decl.fields) {
    if (!isRequired(c.obj, f.name) || isAssigned(env, f.name)) continue;
    if (returnPos === undefined) reportUnassigned(cx, f.name, f.pos);
    else {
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
    if (isRequired(cls.obj, f.name)) reportUnassigned(cx, f.name, f.pos);
  }
}

function reportUnassigned(cx: Cx, name: string, pos: number): void {
  report(
    cx,
    pos,
    "Property '" + name + "' has no initializer and is not definitely assigned in the constructor.",
  );
}

// The properties that a class derived from a class whose constructor lets `this` escape declares must
// accept undefined and be declared with `declare`: the escaped instance can be read before the
// constructor of the derived class assigns its properties, and JavaScript resets a property declared
// without `declare` to undefined when super returns, which could discard a value written meanwhile.
export function checkBaseEscape(cx: Cx, cls: ClassSym): void {
  let b = cls.base;
  while (b !== undefined && (b.generic === undefined ? b : b.generic).escape === undefined) b = b.base;
  if (b === undefined) return;
  for (const f of cls.decl.fields) {
    if (f.declare && !isRequired(cls.obj, f.name)) continue;
    report(
      cx,
      f.pos,
      "property '" + f.name + "' must be declared with 'declare' and accept undefined, because the " +
        "constructor of base class '" + b.name + "' lets 'this' escape before the constructor of '" +
        cls.name + "' runs (tsac allows other code to see the instance only when it cannot read a " +
        "property that is not yet assigned)",
    );
  }
}

// Whether s is a call of super written as a statement
export function superCallOf(s: Stmt): (Expr & { kind: "Call" }) | undefined {
  if (s.kind !== "ExprStmt") return undefined;
  const e = s.expr;
  if (e.kind !== "Call") return undefined;
  const callee = e.callee;
  return callee.kind === "Ident" && callee.name === "super" ? e : undefined;
}

// A call of super written as a statement at the top level of the constructor of cx.ctor. It calls the
// constructor that the base class runs, if any, and assigns the properties of the base class.
export function checkSuperCall(cx: Cx, e: Expr & { kind: "Call" }, env: Env): TExpr | undefined {
  const c = cx.ctor;
  if (c === undefined) return undefined;
  if (c.decl.base === undefined) {
    report(cx, e.callee.pos, "'super' can only be referenced in a derived class.");
    return undefined;
  }
  if (!env.dead && env.vars.has(SUPER_KEY)) {
    report(
      cx,
      e.callee.pos,
      "'super' is called more than once in the constructor (JavaScript throws a ReferenceError when it " +
        "is called again)",
    );
    return undefined;
  }
  const base = c.base;
  const init = base === undefined ? undefined : base.init;
  let out: TExpr | undefined = undefined;
  if (init === undefined) {
    if (e.args.length > 0) {
      report(cx, e.pos, "Expected 0 arguments, but got " + e.args.length + ".");
      return undefined;
    }
  } else {
    const args = checkCallArgs(cx, e.args, e.pos, env, init.params.slice(1), init.required - 1);
    if (args === undefined) return undefined;
    const self = lookup(cx, "this");
    if (self === undefined || self.k !== "var") return undefined;
    recordCall(cx, init, e.pos);
    invalidateCall(cx, env, init);
    const recv: TExpr[] = [{ k: "var", sym: self.sym }];
    out = { k: "call", fn: init, args: recv.concat(args) };
  }
  if (!env.dead) {
    env.vars.set(SUPER_KEY, NEVER);
    if (base !== undefined) {
      for (const p of base.obj.props) markAssigned(env, p.name);
    }
  }
  return out;
}

// A use of super other than a call written as a statement at the top level of a constructor
export function reportMisplacedSuper(cx: Cx, pos: number): void {
  const c = cx.ctor;
  if (c === undefined) {
    report(
      cx,
      pos,
      "Super calls are not permitted outside constructors or in nested functions inside constructors.",
    );
  } else if (c.decl.base === undefined) {
    report(cx, pos, "'super' can only be referenced in a derived class.");
  } else {
    report(
      cx,
      pos,
      "a call of 'super' must be a statement at the top level of the constructor (tsac requires this so " +
        "that the constructor calls it exactly once before it uses 'this')",
    );
  }
}

// JavaScript evaluates the base class of a class when the class declaration runs
export function checkBaseReady(cx: Cx, cls: ClassSym): void {
  const base = cls.base;
  const b = cls.decl.base;
  if (base === undefined || b === undefined) return;
  // Marks the import of the base class as used, so that its module is evaluated first
  lookup(cx, b.name);
  if (base.sym.ready) {
    recordRead(cx, base.sym);
    return;
  }
  report(
    cx,
    b.pos,
    isImported(cx, b.name)
      ? notEvaluatedMessage(b.name)
      : "Class '" + b.name + "' used before its declaration.",
  );
}

// A read of the binding of class cls, written as text, by `new` or a call of a static method. JavaScript
// initializes the binding when the class declaration runs, so the same rules as for a top-level const
// apply (see checkBinding). imported tells whether the binding comes from another module. Returns false
// when the read is reported.
function checkClassRead(cx: Cx, cls: ClassSym, text: string, imported: boolean, pos: number): boolean {
  const sym = cls.sym;
  if (!sym.ready && imported) {
    report(cx, pos, notEvaluatedMessage(text));
    return false;
  }
  if (!sym.ready) {
    report(cx, pos, "Class '" + cls.name + "' used before its declaration.");
    return false;
  }
  recordRead(cx, sym);
  return true;
}

// The class that e names, written as `C` or `ns.C`, or undefined when e names no class
export function classNamed(cx: Cx, e: Expr): ClassSym | undefined {
  if (e.kind === "Ident") {
    const b = lookup(cx, e.name);
    return b !== undefined && b.k === "class" ? b.cls : undefined;
  }
  if (e.kind !== "Member") return undefined;
  const ns = namespaceMember(cx, e);
  const b = ns.binding;
  return b !== undefined && b.k === "class" ? b.cls : undefined;
}

// `C.name`, a read of a static property of class cls, written as `C` or `ns.C`. A static property is
// inherited, and tsac does not support assigning it.
export function checkStaticRead(cx: Cx, e: Expr & { kind: "Member" }, cls: ClassSym, env: Env): Checked {
  let c: ClassSym | undefined = cls;
  let sym: VarSym | undefined = undefined;
  while (c !== undefined && sym === undefined) {
    sym = c.staticProps.get(e.name);
    c = c.base;
  }
  const owner = e.object;
  const text = owner.kind === "Ident" ? owner.name : cls.name;
  const imported = owner.kind !== "Ident" || isImported(cx, owner.name);
  if (sym === undefined) {
    report(
      cx,
      e.pos,
      findStatic(cls, e.name) !== undefined
        ? "static methods can only be called ('" + text + "." + e.name + "(...)')"
        : "Property '" + e.name + "' does not exist on type 'typeof " + cls.name + "'.",
    );
    return errorResult();
  }
  if (!checkClassRead(cx, cls, text, imported, e.pos)) return errorResult();
  if (!sym.ready && !imported) {
    report(cx, e.pos, "Property '" + e.name + "' is used before its initialization.");
    return errorResult();
  }
  return checkBinding(cx, { k: "var", sym: sym }, text + "." + e.name, imported, e.pos, env);
}

// `C.name(args)`, a call of a static method of class cls, written as `C` or `ns.C`
export function checkStaticCall(
  cx: Cx,
  e: Expr & { kind: "Call" },
  callee: Expr & { kind: "Member" },
  cls: ClassSym,
  env: Env,
): Checked {
  const fn = findStatic(cls, callee.name);
  if (fn === undefined) {
    report(
      cx,
      callee.pos,
      "Property '" + callee.name + "' does not exist on type 'typeof " + cls.name + "'.",
    );
    return errorResult();
  }
  const owner = callee.object;
  const text = owner.kind === "Ident" ? owner.name : cls.name;
  const imported = owner.kind !== "Ident" || isImported(cx, owner.name);
  if (!checkClassRead(cx, cls, text, imported, callee.pos)) return errorResult();
  if (fn.typeParams.length > 0) return checkGenericCall(cx, fn, e, env, undefined);
  recordCall(cx, fn, e.pos);
  const args = checkCallArgs(cx, e.args, e.pos, env, fn.params, fn.required);
  if (args === undefined) return errorResult();
  invalidateCall(cx, env, fn);
  return {
    e: { k: "call", fn: fn, args: args },
    ty: fn.ret === undefined ? NEVER : fn.ret,
    rep: repOfType(fn.ret),
  };
}

// `new C(args)`.
export function checkNewClass(cx: Cx, e: Expr & { kind: "New" }, generic: ClassSym, env: Env): Checked {
  let cls = generic;
  if (e.typeArgs !== undefined) {
    if (generic.typeParams.length === 0) {
      report(cx, e.pos, "Type '" + generic.name + "' is not generic.");
      return errorResult();
    }
    const ref: TypeNode = {
      kind: "TRef",
      name: e.callee,
      qualifier: undefined,
      args: e.typeArgs,
      pos: e.pos,
    };
    const inst = classOf(cx, resolveType(cx, ref));
    if (inst === undefined) return errorResult();
    cls = inst;
  }
  if (!checkClassRead(cx, generic, e.callee, isImported(cx, e.callee), e.pos)) return errorResult();
  let args: TExpr[] = [];
  let inferred = false;
  const gi = generic.init;
  if (e.typeArgs === undefined && generic.typeParams.length > 0 && gi !== undefined) {
    // The type arguments are inferred from the arguments of the constructor that `new` runs
    const r = inferCall(cx, generic.typeParams, e.args, e.pos, env, gi.params.slice(1), gi.required - 1);
    if (r === undefined) return errorResult();
    const inst = classOf(cx, substitute(cx, [{ k: "obj", obj: generic.obj }], r.map, e.pos));
    if (inst === undefined) return errorResult();
    cls = inst;
    args = r.args;
    inferred = true;
  } else if (e.typeArgs === undefined && generic.typeParams.length > 0) {
    report(cx, e.pos, "the type arguments of '" + generic.name + "' cannot be inferred without arguments");
    return errorResult();
  }
  const ctor = cls.init;
  if (inferred && ctor !== undefined) {
    recordCall(cx, ctor, e.pos);
    invalidateCall(cx, env, ctor);
  } else if (ctor === undefined) {
    if (e.args.length > 0) {
      report(cx, e.pos, "Expected 0 arguments, but got " + e.args.length + ".");
      return errorResult();
    }
  } else {
    const checked = checkCallArgs(cx, e.args, e.pos, env, ctor.params.slice(1), ctor.required - 1);
    if (checked === undefined) return errorResult();
    args = checked;
    recordCall(cx, ctor, e.pos);
    invalidateCall(cx, env, ctor);
  }
  return {
    e: { k: "new", layout: layoutOf(cx, cls.obj), init: ctor, args: args },
    ty: [{ k: "obj", obj: cls.obj }],
    rep: "obj",
  };
}
