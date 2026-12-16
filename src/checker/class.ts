import { Access, ClassDecl, Constructor, Expr, Method, Param, Stmt, TypeNode } from "../ast.ts";
import { ClassDesc, FuncSym, TExpr, VarSym } from "../tir.ts";
import {
  assignable,
  findProp,
  FnParam,
  ObjType,
  STRING,
  Type,
  typeEquals,
  typeToShortString,
  typeToString,
  UNDEFINED,
  union,
} from "../types.ts";
import {
  checkCallArgs,
  checkFuncCall,
  inferCall,
  notEvaluatedMessage,
  recordCall,
  recordRead,
} from "./call.ts";
import {
  acceptsUndefined,
  arityOk,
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
import { checkBinding } from "./expr.ts";
import { isImported, lookup, namespaceMember, newVarSym } from "./names.ts";
import {
  checkRestType,
  declareTypeParams,
  layoutOf,
  mentionsParam,
  newLayout,
  resolveType,
  substitute,
  typeKey,
  typeParamScope,
} from "./resolve.ts";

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
    required = 1;
  }
  for (const p of params) {
    if (seen.includes(p.name)) report(cx, p.pos, "Duplicate identifier '" + p.name + "'.");
    seen.push(p.name);
    const sym = newVarSym(cx, p.name, false, false, p.pos);
    const declared = resolveType(cx, p.type);
    if (p.rest) checkRestType(cx, declared, p.pos);
    sym.declared = p.optional || p.init !== undefined ? union(declared, UNDEFINED) : declared;
    sym.ready = true;
    syms.push(sym);
    if (!p.optional && !p.rest && p.init === undefined) required = syms.length;
  }
  const last = params[params.length - 1];
  let out: Type | undefined = undefined;
  if (ret !== undefined && !(ret.kind === "TPrim" && ret.name === "void")) out = resolveType(cx, ret);
  return {
    name: name,
    params: syms,
    required: required,
    rest: last !== undefined && last.rest,
    overloads: [],
    ret: out,
    cname: cname,
    vslot: undefined,
    typeParams: [],
    env: undefined,
  };
}

// The constructor of a class. One that the parser added to a derived class takes the parameters of
// the base constructor, as TypeScript's ES2015 output `constructor() { super(...arguments); }` does.
function ctorSym(
  cx: Cx,
  name: string,
  decl: Constructor,
  base: ClassSym | undefined,
  cname: string,
  self: Type,
): FuncSym {
  const init = base === undefined ? undefined : base.init;
  if (!decl.synthesized || init === undefined) {
    return newFuncSym(cx, name, decl.params, undefined, cname, self, decl.pos);
  }
  const fn = newFuncSym(cx, name, [], undefined, cname, self, decl.pos);
  for (const p of init.params.slice(1)) {
    const sym = newVarSym(cx, p.name, false, false, decl.pos);
    sym.declared = p.declared;
    sym.ready = true;
    fn.params.push(sym);
  }
  fn.required = init.required;
  fn.rest = init.rest;
  return fn;
}

// The body of a constructor; for one that the parser added to a derived class, a call of 'super' with
// its parameters.
export function ctorBody(c: ClassDecl, decl: Constructor, fn: FuncSym): Stmt[] {
  if (!decl.synthesized || c.base === undefined) return decl.body;
  const pos = decl.pos;
  const args: Expr[] = [];
  for (const p of fn.params.slice(1)) args.push({ kind: "Ident", name: p.name, pos: pos });
  const call: Expr = {
    kind: "Call",
    callee: { kind: "Ident", name: "super", pos: pos },
    typeArgs: undefined,
    args: args,
    pos: pos,
  };
  return [{ kind: "ExprStmt", expr: call, pos: pos }];
}

function instanceType(cx: Cx, c: ClassDecl): ObjType | undefined {
  const entry = cx.mod.types.get(c.name);
  if (entry === undefined || !entry.isClass || entry.decl.pos !== c.pos || entry.type === undefined) {
    return undefined;
  }
  const m = entry.type[0];
  if (m === undefined || m.k !== "obj") return undefined;
  return m.obj;
}

export function baseDeclared(cx: Cx, c: ClassDecl): boolean {
  const o = instanceType(cx, c);
  if (o === undefined || o.base === undefined) return true;
  return classSymOf(cx, o.base) !== undefined;
}

export function classSymOf(cx: Cx, o: ObjType): ClassSym | undefined {
  const known = cx.classes.get(o.id);
  if (known !== undefined) return known;
  const g = o.generic === undefined ? undefined : cx.classes.get(o.generic.id);
  if (g === undefined) return undefined;
  return declareInstance(cx, g, o);
}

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
  const prefix = concrete ? instanceName(cx, g.cname, obj.typeArgs) : g.cname;
  cx.typeParams = bindings;
  const self: Type = [{ k: "obj", obj: obj }];
  const base = obj.base === undefined ? undefined : classSymOf(cx, obj.base);
  const methods = new Map<string, FuncSym>();
  let vtable: FuncSym[] = base === undefined ? [] : base.desc.vtable.slice();
  for (const f of g.decl.methods) {
    const key = methodKey(f);
    const gf = g.methods.get(key);
    if (gf === undefined) continue;
    const own = declareTypeParams(cx, f.typeParams, bindings);
    const fn = newFuncSym(cx, gf.name, f.params, f.ret, prefix + memberCName(f), self, f.pos);
    cx.typeParams = bindings;
    fn.typeParams = own;
    fn.overloads = declareOverloads(cx, f, fn, self, bindings, false);
    methods.set(key, fn);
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
    const overridden = slot.root === gf || base === undefined ? undefined : findMethod(base, key);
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
    : ctorSym(cx, gc.name, decl, base, prefix + "_new", self);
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
        params: decl.params,
        body: ctorBody(g.decl, decl, ctor),
        pos: decl.pos,
        bindings: bindings,
        mod: g.mod,
        ctor: cls,
        name: name,
      });
    }
    for (const f of g.decl.methods) {
      const fn = methods.get(methodKey(f));
      if (fn === undefined || fn.typeParams.length > 0) continue;
      cx.instanceBodies.push({
        fn: fn,
        params: f.params,
        body: f.body,
        pos: f.pos,
        bindings: bindings,
        mod: g.mod,
        ctor: undefined,
        name: name,
      });
    }
  }
  cx.mod = savedMod;
  cx.typeParams = savedParams;
  return cls;
}

// Declares the overload signatures of a method. Besides the compatibility that tsc checks
// (isImplementationCompatibleWithOverload), zelk requires that each parameter type of the implementation
// accepts the signature's, so that a call converts each argument to the implementation's parameter type
// without a run-time check.
function declareOverloads(
  cx: Cx,
  m: Method,
  impl: FuncSym,
  self: Type,
  scope: Map<string, Type>,
  check: boolean,
): FuncSym[] {
  const out: FuncSym[] = [];
  for (const s of m.overloads) {
    if (m.typeParams.length > 0) {
      report(cx, s.pos, "overload signatures of generic methods are not supported yet");
      continue;
    }
    const own = declareTypeParams(cx, s.typeParams, scope);
    const sig = newFuncSym(cx, impl.name, s.params, s.ret, impl.cname, self, s.pos);
    cx.typeParams = scope;
    sig.typeParams = own;
    if (check && !overloadCompatible(sig, impl)) {
      report(cx, s.pos, "This overload signature is not compatible with its implementation signature.");
    }
    out.push(sig);
  }
  return out;
}

function overloadCompatible(sig: FuncSym, impl: FuncSym): boolean {
  if (sig.rest !== impl.rest || sig.required < impl.required) return false;
  if (sig.rest ? sig.params.length !== impl.params.length : sig.params.length > impl.params.length) {
    return false;
  }
  for (let i = 1; i < sig.params.length; i++) {
    const p = sig.params[i];
    const q = impl.params[i];
    if (p === undefined || q === undefined || !assignable(p.declared, q.declared)) return false;
  }
  const r = sig.ret;
  const s = impl.ret;
  if (r === undefined) return true;
  return s !== undefined && (assignable(r, s) || assignable(s, r));
}

function genericSrc(
  f: Method,
  bindings: Map<string, Type>,
  mod: ModuleScope,
  self: Type | undefined,
): GenericSrc {
  return { params: f.params, ret: f.ret, body: f.body, pos: f.pos, bindings: bindings, mod: mod, self: self };
}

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
  const inst = newFuncSym(
    cx,
    fn.name,
    src.params,
    src.ret,
    instanceName(cx, fn.cname, args),
    src.self,
    src.pos,
  );
  cx.mod = savedMod;
  cx.typeParams = savedParams;
  cx.fnInstances.set(key, inst);
  const names: string[] = [];
  for (const a of args) names.push(typeToShortString(a));
  cx.instanceBodies.push({
    fn: inst,
    params: src.params,
    body: src.body,
    pos: src.pos,
    bindings: bindings,
    mod: src.mod,
    ctor: undefined,
    name: fn.name + "<" + names.join(", ") + ">",
  });
  return inst;
}

function instanceName(cx: Cx, prefix: string, args: Type[]): string {
  const names: string[] = [];
  for (const a of args) names.push(typeToShortString(a));
  const s = names.join(",");
  let name = prefix + "_";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if ((c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57)) name += s.slice(i, i + 1);
    else name += "_" + c + "_";
  }
  let out = name;
  for (let n = 2; cx.instanceNames.has(out); n++) out = name + "_" + n;
  cx.instanceNames.set(out, true);
  return out;
}

export function addCall(cx: Cx, from: string, to: string): void {
  const calls = cx.calls.get(from);
  if (calls === undefined) cx.calls.set(from, [to]);
  else calls.push(to);
}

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
    } else if (base !== undefined && findAccessor(base, f.name) !== undefined) {
      report(
        cx,
        f.pos,
        "'" + f.name + "' is defined as an accessor in class '" + base.name +
          "', but is overridden here in '" +
          c.name + "' as an instance property.",
      );
    }
  }
  let vtable: FuncSym[] = [];
  if (base !== undefined) vtable = base.desc.vtable.slice();
  const methods = new Map<string, FuncSym>();
  for (const f of c.methods) {
    const key = methodKey(f);
    const clash = f.kind === "method"
      ? methods.has("get " + f.name) || methods.has("set " + f.name)
      : methods.has(f.name);
    if (methods.has(key) || clash || findProp(obj, f.name) !== undefined) {
      report(cx, f.pos, "Duplicate identifier '" + f.name + "'.");
      continue;
    }
    const own = declareTypeParams(cx, f.typeParams, classScope);
    const fn = newFuncSym(cx, c.name + "." + f.name, f.params, f.ret, cname + memberCName(f), self, f.pos);
    cx.typeParams = classScope;
    fn.typeParams = own;
    fn.overloads = declareOverloads(cx, f, fn, self, classScope, true);
    methods.set(key, fn);
    const overridden = base === undefined ? undefined : findMethod(base, key);
    if (base !== undefined) checkOverrideKind(cx, c, f, base);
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
    const sig = f.overloads[0];
    if (sig !== undefined) report(cx, sig.pos, "overload signatures of static methods are not supported yet");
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
    : ctorSym(cx, "new " + c.name, decl, base, cname + "_new", self);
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
  cx.classes.set(obj.id, cls);
  checkImplements(cx, cls);
  checkAbstractImplemented(cx, cls);
  cx.typeParams = new Map();
  top.names.set(c.name, { k: "class", cls: cls });
}

// Checks that the instances of a class are assignable to each interface that it implements, as
// TypeScript does: each property of the interface is a public property, accessor or method of the class
// whose type is assignable to the type of the property.
function checkImplements(cx: Cx, cls: ClassSym): void {
  for (const node of cls.decl.implements) {
    const t = resolveType(cx, node);
    const m = t[0];
    if (t.length !== 1 || m === undefined || m.k !== "obj") {
      report(
        cx,
        node.pos,
        "A class can only implement an object type or intersection of object types with statically known " +
          "members.",
      );
      continue;
    }
    const head = "Class '" + cls.name + "' incorrectly implements interface '" + typeToString(t) + "'. ";
    for (const p of m.obj.props) {
      const key = findAccessor(cls, p.name) !== undefined ? "get " + p.name : p.name;
      const ty = memberType(cls, key);
      const d = memberDecl(cls, key);
      if (ty === undefined) {
        report(
          cx,
          node.pos,
          head + "Property '" + p.name + "' is missing in type '" + cls.name + "' but required in type '" +
            typeToString(t) + "'.",
        );
      } else if (d !== undefined && d.access !== "public") {
        report(cx, node.pos, head + "Property '" + p.name + "' is not public in type '" + cls.name + "'.");
      } else if (!assignable(ty, p.type)) {
        report(cx, node.pos, head + "Types of property '" + p.name + "' are incompatible.");
      }
    }
  }
}

// The type of reading the instance member with the given key (see methodKey).
function memberType(cls: ClassSym, key: string): Type | undefined {
  const fn = findMethod(cls, key);
  if (fn === undefined) {
    const p = findProp(cls.obj, key);
    return p === undefined ? undefined : p.type;
  }
  if (key.slice(0, 4) === "get ") return fn.ret === undefined ? UNDEFINED : fn.ret;
  const params: FnParam[] = [];
  for (let i = 1; i < fn.params.length; i++) {
    const v = fn.params[i];
    if (v !== undefined) params.push({ name: v.name, type: v.declared, optional: i >= fn.required });
  }
  return [{ k: "fn", params: params, rest: fn.rest, ret: fn.ret }];
}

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

function ownToString(methods: Map<string, FuncSym>, base: ClassSym | undefined): FuncSym | undefined {
  const own = methods.get("toString");
  if (own !== undefined && own.typeParams.length === 0) return own;
  return base === undefined ? undefined : base.desc.toString;
}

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
  } else if (!f.override && overrides && base !== undefined && (f.abstract || !overridesAbstract(base, f))) {
    report(
      cx,
      f.pos,
      "This member must have an 'override' modifier because it overrides a member in the base class '" +
        base.name + "'.",
    );
  }
}

// Whether the method that f overrides in the base class is abstract: tsc does not require 'override' on
// its implementation, even with noImplicitOverride.
function overridesAbstract(base: ClassSym, f: Method): boolean {
  const key = methodKey(f);
  let c: ClassSym | undefined = base;
  while (c !== undefined) {
    for (const m of c.decl.methods) {
      if (methodKey(m) === key) return m.abstract;
    }
    c = c.base;
  }
  return false;
}

function notImplemented(cls: ClassSym, member: string, owner: ClassSym): string {
  return "Non-abstract class '" + cls.name + "' does not implement inherited abstract member '" + member +
    "' from class '" + owner.name + "'.";
}

// Reports a class that is not abstract and inherits an abstract method that no class between it and the
// declaring class implements.
function checkAbstractImplemented(cx: Cx, cls: ClassSym): void {
  if (cls.decl.abstract) return;
  let a: ClassSym | undefined = cls.base;
  while (a !== undefined) {
    for (const m of a.decl.methods) {
      if (m.abstract && findMethod(cls, methodKey(m)) === a.methods.get(methodKey(m))) {
        report(cx, cls.decl.pos, notImplemented(cls, m.name, a));
        return;
      }
    }
    for (const f of a.decl.fields) {
      if (f.abstract) report(cx, cls.decl.pos, notImplemented(cls, f.name, a));
    }
    a = a.base;
  }
}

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
      overridden.name + "' that it overrides, and may declare fewer parameters (zelk does not support " +
      "overriding methods with other types yet)",
  );
}

function findStatic(cls: ClassSym, name: string): FuncSym | undefined {
  let c: ClassSym | undefined = cls;
  while (c !== undefined) {
    const fn = c.statics.get(name);
    if (fn !== undefined) return fn;
    c = c.base;
  }
  return undefined;
}

// The key of a method in ClassSym.methods: its name, or for an accessor 'get' or 'set' and its name.
export function methodKey(m: Method): string {
  return m.kind === "method" ? m.name : m.kind + " " + m.name;
}

// The suffix of the C name of a method: '#' of a private name and the accessor kind become part of
// the tag, so that the name stays a C identifier and differs from the names of other members.
function memberCName(m: Method): string {
  const priv = m.name.slice(0, 1) === "#";
  const computed = m.name.slice(0, 1) === "[";
  const tag = (m.kind === "method" ? "m" : m.kind) + (computed ? "s" : "");
  return "_" + (priv ? "p" : "") + tag + "_" +
    (priv ? m.name.slice(1) : computed ? m.name.slice(1, -1) : m.name);
}

export function findAccessor(cls: ClassSym, name: string): FuncSym | undefined {
  const getter = findMethod(cls, "get " + name);
  return getter !== undefined ? getter : findMethod(cls, "set " + name);
}

// Rejects a member that a JavaScript class would not inherit the way zelk's dispatch does: a member
// with a private name of the base class (each class has its own), a method or property in place of an
// accessor of the base class and the reverse, and one accessor of a pair (the derived property would
// lack the other).
function checkOverrideKind(cx: Cx, c: ClassDecl, f: Method, base: ClassSym): void {
  if (f.name.slice(0, 1) === "#") {
    if (findMethod(base, methodKey(f)) !== undefined) {
      report(
        cx,
        f.pos,
        "declaring private name '" + f.name + "' that base class '" + base.name + "' also declares is not " +
          "supported yet",
      );
    }
    return;
  }
  if (f.kind === "method") {
    if (findAccessor(base, f.name) === undefined) return;
    report(
      cx,
      f.pos,
      "Class '" + base.name + "' defines instance member accessor '" + f.name + "', but extended class '" +
        c.name + "' defines it as instance member function.",
    );
    return;
  }
  if (findMethod(base, f.name) !== undefined) {
    report(
      cx,
      f.pos,
      "Class '" + base.name + "' defines instance member function '" + f.name + "', but extended class '" +
        c.name + "' defines it as instance member accessor.",
    );
    return;
  }
  const other = f.kind === "get" ? "set" : "get";
  if (findMethod(base, other + " " + f.name) === undefined) return;
  for (const m of c.methods) {
    if (m.kind === other && m.name === f.name) return;
  }
  report(
    cx,
    f.pos,
    "overriding only the '" + f.kind + "' accessor of '" + f.name + "' is not supported (the property of '" +
      c.name + "' would have no '" + other + "' accessor; declare both)",
  );
}

export function findMethod(cls: ClassSym, name: string): FuncSym | undefined {
  let c: ClassSym | undefined = cls;
  while (c !== undefined) {
    const fn = c.methods.get(name);
    if (fn !== undefined) return fn;
    c = c.base;
  }
  return undefined;
}

export function classOf(cx: Cx, t: Type): ClassSym | undefined {
  const m = t[0];
  if (t.length !== 1 || m === undefined || m.k !== "obj" || !m.obj.nominal) return undefined;
  return classSymOf(cx, m.obj);
}

function initKey(name: string): string {
  return "@" + name;
}

const SUPER_KEY = "@super()";

export function isThis(e: Expr): boolean {
  const u = unparen(e);
  return u.kind === "Ident" && u.name === "this";
}

// Whether the constructor of the class must assign the property: an abstract property is assigned by a
// subclass.
function isRequired(c: ClassSym, name: string): boolean {
  for (const f of c.decl.fields) {
    if (f.name === name && f.abstract) return false;
  }
  const p = findProp(c.obj, name);
  return p !== undefined && !acceptsUndefined(p.type);
}

function isAssigned(env: Env, name: string): boolean {
  return env.dead || env.vars.has(initKey(name));
}

export function markAssigned(env: Env, name: string): void {
  if (!env.dead) env.vars.set(initKey(name), NEVER);
}

function unassigned(cls: ClassSym, env: Env): string | undefined {
  for (const p of cls.obj.props) {
    if (isRequired(cls, p.name) && !isAssigned(env, p.name)) return p.name;
  }
  return undefined;
}

export function checkThisPropRead(cx: Cx, env: Env, name: string, pos: number): void {
  const c = cx.ctor;
  if (c === undefined || !isRequired(c, name) || isAssigned(env, name)) return;
  report(cx, pos, "Property '" + name + "' is used before being assigned.");
}

export function checkThisReady(cx: Cx, env: Env, pos: number): boolean {
  const c = cx.ctor;
  if (c === undefined || c.decl.base === undefined || env.dead || env.vars.has(SUPER_KEY)) return true;
  report(cx, pos, "'super' must be called before accessing 'this' in the constructor of a derived class.");
  return false;
}

export function callableBeforeInit(cx: Cx, cls: ClassSym, name: string): boolean {
  let owner: ClassSym | undefined = cls;
  while (owner !== undefined && !owner.methods.has(name)) owner = owner.base;
  if (owner === undefined) return false;
  for (const d of cx.classes.values()) {
    if (d !== owner && d.methods.has(name) && isDerived(d, cls)) return false;
  }
  for (const m of owner.decl.methods) {
    if (methodKey(m) === name) return !stmtsUseThis(m.body);
  }
  return false;
}

function isDerived(d: ClassSym, cls: ClassSym): boolean {
  let c: ClassSym | undefined = d;
  while (c !== undefined) {
    if (c.decl === cls.decl) return true;
    c = c.base;
  }
  return false;
}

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
    case "ClassAlias":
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
      if (init !== undefined && init.kind === "VarList") {
        for (const d of init.decls) {
          if (stmtUsesThis(d)) return true;
        }
      } else if (init !== undefined && exprUsesThis(init)) {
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
    case "Try":
      return stmtsUseThis(s.body) || (s.handler !== undefined && stmtsUseThis(s.handler.body)) ||
        (s.finalizer !== undefined && stmtsUseThis(s.finalizer));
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
    case "Regex":
    case "Bool":
    case "Checked":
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
    case "NonNull":
    case "AsConst":
    case "InstanceOf":
    case "Spread":
    case "ArrayRest":
      return exprUsesThis(e.expr);
    case "OptChain":
      return exprUsesThis(e.object) || exprUsesThis(e.rest);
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
      "property is assigned, zelk allows 'this' only in property reads and writes and in calls of methods " +
      "that use 'this' only to assign its properties and that no derived class overrides, so that no other " +
      "code can read a property that is still undefined)",
  );
}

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
    if (!isRequired(c, f.name) || isAssigned(env, f.name)) continue;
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

export function checkNoCtor(cx: Cx, cls: ClassSym): void {
  for (const f of cls.decl.fields) {
    if (isRequired(cls, f.name)) reportUnassigned(cx, f.name, f.pos);
  }
}

function reportUnassigned(cx: Cx, name: string, pos: number): void {
  report(
    cx,
    pos,
    "Property '" + name + "' has no initializer and is not definitely assigned in the constructor.",
  );
}

export function checkBaseEscape(cx: Cx, cls: ClassSym): void {
  let b = cls.base;
  while (b !== undefined && (b.generic === undefined ? b : b.generic).escape === undefined) b = b.base;
  if (b === undefined) return;
  for (const f of cls.decl.fields) {
    if (f.declare && !isRequired(cls, f.name)) continue;
    report(
      cx,
      f.pos,
      "property '" + f.name + "' must be declared with 'declare' and accept undefined, because the " +
        "constructor of base class '" + b.name + "' lets 'this' escape before the constructor of '" +
        cls.name + "' runs (zelk allows other code to see the instance only when it cannot read a " +
        "property that is not yet assigned)",
    );
  }
}

export function superCallOf(s: Stmt): (Expr & { kind: "Call" }) | undefined {
  if (s.kind !== "ExprStmt") return undefined;
  const e = s.expr;
  if (e.kind !== "Call") return undefined;
  const callee = e.callee;
  return callee.kind === "Ident" && callee.name === "super" ? e : undefined;
}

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
    if (!arityOk(cx, e.pos, e.args.length, 0, 0)) return undefined;
  } else {
    // The constructor that the parser added passes its rest parameter's array on as it is.
    const ctor = c.decl.ctor;
    const packs = init.rest && (ctor === undefined || !ctor.synthesized);
    const args = checkCallArgs(cx, e.args, e.pos, env, init.params.slice(1), init.required - 1, packs);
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
      "a call of 'super' must be a statement at the top level of the constructor (zelk requires this so " +
        "that the constructor calls it exactly once before it uses 'this')",
    );
  }
}

export function checkBaseReady(cx: Cx, cls: ClassSym): void {
  const base = cls.base;
  const b = cls.decl.base;
  if (base === undefined || b === undefined) return;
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
  return checkFuncCall(cx, fn, e, env);
}

export function checkNewClass(cx: Cx, e: Expr & { kind: "New" }, generic: ClassSym, env: Env): Checked {
  let cls = generic;
  if (e.typeArgs !== undefined) {
    if (generic.typeParams.length === 0) {
      report(cx, e.pos, "Type '" + generic.name + "' is not generic.");
      return errorResult();
    }
    const ref: TypeNode = {
      kind: "TRef",
      name: generic.mod === cx.mod ? generic.name : e.callee,
      qualifier: undefined,
      args: e.typeArgs,
      pos: e.pos,
    };
    const inst = classOf(cx, resolveType(cx, ref));
    if (inst === undefined) return errorResult();
    cls = inst;
  }
  if (!checkClassRead(cx, generic, e.callee, isImported(cx, e.callee), e.pos)) return errorResult();
  if (generic.decl.abstract) {
    report(cx, e.pos, "Cannot create an instance of an abstract class.");
    return errorResult();
  }
  let args: TExpr[] = [];
  let inferred = false;
  const gi = generic.init;
  if (e.typeArgs === undefined && generic.typeParams.length > 0 && gi !== undefined) {
    const r = inferCall(
      cx,
      generic.typeParams,
      e.args,
      e.pos,
      env,
      gi.params.slice(1),
      gi.required - 1,
      gi.rest,
      undefined,
    );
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
    if (!arityOk(cx, e.pos, e.args.length, 0, 0)) return errorResult();
  } else {
    const checked = checkCallArgs(cx, e.args, e.pos, env, ctor.params.slice(1), ctor.required - 1, ctor.rest);
    if (checked === undefined) return errorResult();
    args = checked;
    recordCall(cx, ctor, e.pos);
    invalidateCall(cx, env, ctor);
  }
  return {
    e: { k: "new", layout: layoutOf(cx, cls.obj), init: ctor, args: args, stack: false },
    ty: [{ k: "obj", obj: cls.obj }],
    rep: "obj",
  };
}

interface MemberDecl {
  owner: ClassSym;
  access: Access;
  readonly: boolean;
}

// The declaration of the instance member with the given key (see methodKey) in cls or a base class.
function memberDecl(cls: ClassSym, key: string): MemberDecl | undefined {
  let c: ClassSym | undefined = cls;
  while (c !== undefined) {
    for (const f of c.decl.fields) {
      if (f.name === key) return { owner: c, access: f.access, readonly: f.readonly };
    }
    for (const m of c.decl.methods) {
      if (methodKey(m) === key) return { owner: c, access: m.access, readonly: false };
    }
    c = c.base;
  }
  return undefined;
}

// The class whose body contains the code being checked: the class of 'this' in the innermost
// method or constructor.
function enclosingClass(cx: Cx): ClassSym | undefined {
  let s: Scope | undefined = cx.scope;
  while (s !== undefined) {
    const b = s.names.get("this");
    if (b !== undefined) return b.k === "var" ? classOf(cx, b.sym.declared) : undefined;
    s = s.parent;
  }
  return undefined;
}

// Reports an access to a private or protected member from outside the class body that may access it,
// as TypeScript does: a private member (also one with a '#' name) within the body of the class that
// declares it, and a protected member also within the bodies of its subclasses.
export function checkAccess(cx: Cx, cls: ClassSym, key: string, name: string, pos: number): boolean {
  const d = memberDecl(cls, key);
  if (d === undefined || d.access === "public") return true;
  const here = enclosingClass(cx);
  if (d.access === "private" && here !== undefined && here.decl === d.owner.decl) return true;
  if (d.access === "protected" && here !== undefined && isDerived(here, d.owner)) return true;
  const owner = d.owner.name;
  if (name.slice(0, 1) === "#") {
    report(
      cx,
      pos,
      "Property '" + name + "' is not accessible outside class '" + owner + "' because it has a private " +
        "identifier.",
    );
  } else if (d.access === "private") {
    report(cx, pos, "Property '" + name + "' is private and only accessible within class '" + owner + "'.");
  } else {
    report(
      cx,
      pos,
      "Property '" + name + "' is protected and only accessible within class '" + owner + "' and its " +
        "subclasses.",
    );
  }
  return false;
}

// Reports an assignment to a readonly property other than one to 'this' in the constructor of the
// class that declares it (TypeScript allows only that one).
export function checkWritable(cx: Cx, cls: ClassSym, target: Expr & { kind: "Member" }): boolean {
  const d = memberDecl(cls, target.name);
  if (d === undefined || !d.readonly) return true;
  const c = cx.ctor;
  if (c !== undefined && c.decl === d.owner.decl && isThis(target.object)) return true;
  report(cx, target.pos, "Cannot assign to '" + target.name + "' because it is a read-only property.");
  return false;
}
