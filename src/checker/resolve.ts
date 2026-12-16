import { ClassDecl, PropSig, Stmt, TypeDecl, TypeNode, TypeParam } from "../ast.ts";
import { Layout, Rep, repOfType } from "../tir.ts";
import {
  arrayOf,
  assignable,
  assignableCovariant,
  BOOLEAN,
  boolLit,
  derivesFrom,
  findProp,
  FnParam,
  mapOf,
  Member,
  NULL,
  NUMBER,
  numLit,
  ObjType,
  Prop,
  setOf,
  STRING,
  strLit,
  SYMBOL,
  tupleOf,
  Type,
  TypeAlias,
  typeEquals,
  TypeParamInfo,
  typeToShortString,
  typeToString,
  UNDEFINED,
  union,
  UNKNOWN,
} from "../types.ts";
import { AliasScope, Cx, NEVER, PendingObj, report, TypeEntry } from "./context.ts";
import { classSymOf, findMethod } from "./class.ts";

const BUILTIN_TYPE_NAMES: string[] = [
  "number",
  "string",
  "boolean",
  "undefined",
  "null",
  "void",
  "unknown",
  "any",
  "never",
  "object",
  "symbol",
  "bigint",
];

export function registerTypes(cx: Cx, stmts: Stmt[]): void {
  for (const stmt of stmts) {
    let s: TypeDecl | undefined = undefined;
    if (stmt.kind === "TypeDecl") s = stmt;
    if (stmt.kind === "ClassDecl") s = classTypeDecl(stmt);
    if (s === undefined) continue;
    if (BUILTIN_TYPE_NAMES.includes(s.name)) {
      const what = stmt.kind === "ClassDecl" ? "Class" : s.isInterface ? "Interface" : "Type alias";
      report(cx, s.pos, what + " name cannot be '" + s.name + "'.");
      continue;
    }
    if (s.name === "Map") {
      report(
        cx,
        s.pos,
        "declaring a type named 'Map' is not supported (it would merge with or shadow the built-in Map)",
      );
      continue;
    }
    const prev = cx.mod.types.get(s.name);
    if (prev !== undefined) {
      if (prev.decl.isInterface && s.isInterface && !prev.isClass && stmt.kind !== "ClassDecl") {
        report(cx, s.pos, "declaration merging of interfaces is not supported");
      } else {
        report(cx, s.pos, "Duplicate identifier '" + s.name + "'.");
      }
      continue;
    }
    cx.mod.types.set(s.name, {
      decl: s,
      isClass: stmt.kind === "ClassDecl",
      base: stmt.kind === "ClassDecl" ? stmt.base : undefined,
      mod: cx.mod,
      type: undefined,
      params: [],
      instances: new Map(),
      aliasInstances: new Map(),
      literals: new Map(),
      resolving: false,
      depth: 0,
    });
  }
}

export function declareTypeParams(cx: Cx, ps: TypeParam[], outer: Map<string, Type>): TypeParamInfo[] {
  const own = newTypeParams(cx, ps, outer);
  resolveTypeParamBounds(cx, own, outer);
  const out: TypeParamInfo[] = [];
  for (const p of own) out.push(p.info);
  return out;
}

// The type parameters without their constraints and defaults, which resolveTypeParamBounds
// resolves. A type declaration resolves them after its own type, so that they can refer to it.
function newTypeParams(
  cx: Cx,
  ps: TypeParam[],
  outer: Map<string, Type>,
): { info: TypeParamInfo; node: TypeParam }[] {
  const out: { info: TypeParamInfo; node: TypeParam }[] = [];
  const own = new Map<string, boolean>();
  const scope = new Map<string, Type>();
  for (const [name, t] of outer) scope.set(name, t);
  for (const p of ps) {
    if (own.has(p.name)) {
      report(cx, p.pos, "Duplicate identifier '" + p.name + "'.");
      continue;
    }
    own.set(p.name, true);
    const info: TypeParamInfo = { name: p.name, id: cx.nextId, constraint: undefined, default: undefined };
    cx.nextId += 1;
    out.push({ info: info, node: p });
    scope.set(p.name, [{ k: "param", param: info }]);
  }
  cx.typeParams = scope;
  return out;
}

function resolveTypeParamBounds(
  cx: Cx,
  own: { info: TypeParamInfo; node: TypeParam }[],
  outer: Map<string, Type>,
): void {
  const scope = new Map<string, Type>(outer);
  for (const p of own) scope.set(p.info.name, [{ k: "param", param: p.info }]);
  cx.typeParams = scope;
  for (const p of own) {
    const c = p.node.constraint;
    if (c !== undefined) p.info.constraint = resolveType(cx, c);
  }
  let optional = false;
  for (let i = 0; i < own.length; i++) {
    const p = own[i];
    if (p === undefined) continue;
    const info = p.info;
    const node = p.node;
    const d = node.default;
    if (d === undefined) {
      if (optional) report(cx, node.pos, "Required type parameters may not follow optional type parameters.");
      continue;
    }
    optional = true;
    // A default can refer to the type parameters declared before it only.
    const visible = new Map<string, Type>(outer);
    for (let j = 0; j < i; j++) {
      const q = own[j];
      if (q !== undefined) visible.set(q.info.name, [{ k: "param", param: q.info }]);
    }
    cx.typeParams = visible;
    info.default = resolveType(cx, d);
    if (info.constraint !== undefined) {
      cx.constraints.push({ arg: info.default, constraint: info.constraint, pos: d.pos });
    }
  }
  cx.typeParams = scope;
}

export function typeParamScope(ps: TypeParamInfo[]): Map<string, Type> {
  const scope = new Map<string, Type>();
  for (const p of ps) scope.set(p.name, [{ k: "param", param: p }]);
  return scope;
}

function classTypeDecl(c: ClassDecl): TypeDecl {
  const props: PropSig[] = [];
  for (const f of c.fields) props.push({ name: f.name, type: f.type, method: false, pos: f.pos });
  return {
    kind: "TypeDecl",
    isInterface: true,
    name: c.name,
    typeParams: c.typeParams,
    extends: [],
    type: { kind: "TObject", props: props, pos: c.pos },
    exported: c.exported,
    pos: c.pos,
  };
}

export function resolveTypes(cx: Cx): void {
  for (const entry of cx.mod.types.values()) {
    if (entry.type === undefined) resolveEntry(cx, entry);
  }
  resolvePending(cx);
}

function resolveEntry(cx: Cx, entry: TypeEntry): void {
  const saved = cx.mod;
  const savedParams = cx.typeParams;
  const savedAlias = cx.alias;
  cx.mod = entry.mod;
  cx.typeParams = new Map();
  cx.alias = undefined;
  const own = newTypeParams(cx, entry.decl.typeParams, new Map());
  for (const p of own) entry.params.push(p.info);
  const node = entry.decl.type;
  if (node.kind === "TObject") {
    let name = entry.decl.name;
    if (entry.params.length > 0) {
      const names: string[] = [];
      for (const p of entry.params) names.push(p.name);
      name += "<" + names.join(", ") + ">";
    }
    const obj = newObjType(cx, name, node, entry.isClass, entry.decl.extends);
    entry.type = [{ k: "obj", obj: obj }];
    if (entry.params.length > 0) {
      cx.genericClasses.set(obj.id, entry);
      for (const p of entry.params) obj.typeArgs.push([{ k: "param", param: p }]);
    }
    if (entry.base !== undefined) obj.base = resolveBase(cx, obj, entry.base);
    resolveTypeParamBounds(cx, own, new Map());
    cx.mod = saved;
    cx.typeParams = savedParams;
    cx.alias = savedAlias;
    return;
  }
  const args: Type[] = [];
  for (const p of entry.params) args.push([{ k: "param", param: p }]);
  cx.alias = args.length === 0 ? undefined : { entry: entry, args: args, params: cx.typeParams };
  entry.resolving = true;
  entry.depth = cx.arrayDepth;
  cx.aliasDepth += 1;
  const t = resolveTypeNode(cx, node);
  cx.aliasDepth -= 1;
  entry.resolving = false;
  cx.alias = undefined;
  if (entry.type === undefined) {
    entry.type = t;
    // As in tsc (getDeclaredTypeOfTypeAlias), the instance with the alias's own type parameters is the alias.
    if (args.length > 0) entry.aliasInstances.set(argsKey(args), t);
    const alias: TypeAlias = { name: entry.decl.name, type: t };
    for (const m of t) {
      if (m.k === "obj" && m.obj.name === undefined) m.obj.aliases.push(alias);
    }
  }
  resolveTypeParamBounds(cx, own, new Map());
  cx.mod = saved;
  cx.typeParams = savedParams;
  cx.alias = savedAlias;
}

function resolveBase(
  cx: Cx,
  obj: ObjType,
  base: { name: string; args: TypeNode[] | undefined; pos: number },
): ObjType | undefined {
  const entry = cx.mod.types.get(base.name);
  if (entry === undefined) {
    report(cx, base.pos, "Cannot find name '" + base.name + "'.");
    return undefined;
  }
  if (!entry.isClass) {
    report(
      cx,
      base.pos,
      entry.decl.isInterface
        ? "Cannot extend an interface '" + base.name + "'. Did you mean 'implements'?"
        : "'" + base.name + "' only refers to a type, but is being used as a value here.",
    );
    return undefined;
  }
  if (entry.type === undefined) resolveEntry(cx, entry);
  const t = typeArgsApplied(cx, entry, base.name, base.args, base.pos);
  const m = t[0];
  if (m === undefined || m.k !== "obj") return undefined;
  if (derivesFrom(m.obj, obj)) {
    report(cx, base.pos, "Type '" + obj.name + "' recursively references itself as a base type.");
    return undefined;
  }
  return m.obj;
}

function newObjType(
  cx: Cx,
  name: string | undefined,
  node: TypeNode & { kind: "TObject" },
  nominal: boolean,
  bases: TypeNode[],
): ObjType {
  const obj: ObjType = {
    id: cx.nextObjId,
    name: name,
    props: [],
    ready: false,
    aliases: [],
    nominal: nominal,
    base: undefined,
    typeArgs: [],
    generic: undefined,
  };
  cx.nextObjId += 1;
  const p: PendingObj = {
    obj: obj,
    node: node,
    mod: cx.mod,
    params: cx.typeParams,
    bases: bases,
    baseObjs: [],
    dry: cx.dry !== 0,
    alias: undefined,
  };
  resolveOrDefer(cx, p);
  return obj;
}

// The properties of an object literal type are resolved at once, except in the body of a type alias, which
// can refer to the alias, and those of a named type, which can refer to itself.
function resolveOrDefer(cx: Cx, p: PendingObj): void {
  if (p.obj.name === undefined && cx.aliasDepth === 0) resolveProps(cx, p);
  else cx.pending.push(p);
}

function typeArgsApplied(
  cx: Cx,
  entry: TypeEntry,
  name: string,
  args: TypeNode[] | undefined,
  pos: number,
): Type {
  const t = entry.type === undefined ? NUMBER : entry.type;
  const own = t[0];
  if (entry.params.length === 0) {
    if (args !== undefined) report(cx, pos, "Type '" + name + "' is not generic.");
    return t;
  }
  const isAlias = entry.decl.type.kind !== "TObject";
  if (!isAlias && (own === undefined || own.k !== "obj")) return t;
  // As in tsc, the message names an interface or a class with its type parameters and an alias without.
  let shown = name;
  if (!isAlias && own !== undefined && own.k === "obj" && own.obj.name !== undefined) shown = own.obj.name;
  let required = 0;
  for (const p of entry.params) {
    if (p.default === undefined) required += 1;
  }
  const given = args === undefined ? 0 : args.length;
  if ((args === undefined && required > 0) || given > entry.params.length || given < required) {
    const count = required === entry.params.length ? "" + required : required + " and " + entry.params.length;
    report(cx, pos, "Generic type '" + shown + "' requires " + count + " type argument(s).");
    return t;
  }
  const types: Type[] = [];
  if (args !== undefined) {
    for (const a of args) types.push(resolveTypeNode(cx, a));
  }
  const bound = new Map<number, Type>();
  for (let i = 0; i < entry.params.length; i++) {
    const p = entry.params[i];
    const a = types[i];
    if (p === undefined) continue;
    if (a !== undefined) {
      bound.set(p.id, a);
      continue;
    }
    const d = p.default;
    if (d === undefined) continue;
    const filled = substType(cx, d, bound, pos);
    bound.set(p.id, filled);
    types.push(filled);
  }
  if (isAlias) {
    // Every use checks the constraints, as in tsc, except a use inside another instance's body: the
    // declaration of that body has been checked with its own type parameters.
    for (const p of entry.params) {
      const c = p.constraint;
      const a = bound.get(p.id);
      if (cx.dry === 0 && c !== undefined && a !== undefined) {
        cx.constraints.push({ arg: a, constraint: substType(cx, c, bound, pos), pos: pos });
      }
    }
    return aliasInstance(cx, entry, types, pos);
  }
  if (own === undefined || own.k !== "obj") return t;
  return classInstanceType(cx, entry, own.obj, types, pos);
}

// An instance of a generic type alias, made once for each list of arguments as tsc does
// (getTypeAliasInstantiation): its body resolved again with the type parameters bound to the arguments, in
// which each type literal is the literal's instance for these arguments (literalInstance). The
// declaration's own resolution has reported the body's errors already, including a reference to the alias
// that does not go through an object type, which reaches this function again while the alias is resolving.
function aliasInstance(cx: Cx, entry: TypeEntry, args: Type[], pos: number): Type {
  if (entry.resolving) return NUMBER;
  let depth = 0;
  for (const a of args) depth = Math.max(depth, typeDepth(cx, a, new Map()));
  if (depth > MAX_INSTANCE_DEPTH) {
    report(cx, pos, "Type instantiation is excessively deep and possibly infinite.");
    return NEVER;
  }
  const key = argsKey(args);
  const known = entry.aliasInstances.get(key);
  if (known !== undefined) return known;
  const saved = cx.mod;
  const savedParams = cx.typeParams;
  const savedAlias = cx.alias;
  const scope = aliasScope(entry, args);
  cx.mod = entry.mod;
  cx.typeParams = scope.params;
  cx.alias = scope;
  cx.dry += 1;
  entry.resolving = true;
  cx.aliasDepth += 1;
  const out = resolveTypeNode(cx, entry.decl.type);
  cx.aliasDepth -= 1;
  entry.resolving = false;
  cx.dry -= 1;
  cx.mod = saved;
  cx.typeParams = savedParams;
  cx.alias = savedAlias;
  // As tsc prints an alias instance by its alias name and arguments, so that the name of a type that
  // contains it grows with its nesting depth only.
  const names: string[] = [];
  for (const a of args) names.push(typeToShortString(a));
  const alias: TypeAlias = { name: entry.decl.name + "<" + names.join(", ") + ">", type: out };
  for (const m of out) {
    if (m.k === "obj" && m.obj.name === undefined && m.obj.aliases.length === 0) m.obj.aliases.push(alias);
  }
  entry.aliasInstances.set(key, out);
  return out;
}

function aliasScope(entry: TypeEntry, args: Type[]): AliasScope {
  const params = new Map<string, Type>();
  for (let i = 0; i < entry.params.length; i++) {
    const p = entry.params[i];
    const a = args[i];
    if (p !== undefined && a !== undefined) params.set(p.name, a);
  }
  return { entry: entry, args: args, params: params };
}

function argsKey(args: Type[]): string {
  const keys: string[] = [];
  for (const a of args) keys.push(typeKey(a));
  return keys.join(",");
}

// The instance of a type literal in the body of a generic type alias. As tsc instantiates an anonymous
// object type (getObjectTypeInstantiation), it is identified by the literal and the arguments of the type
// parameters that the literal mentions, and made once, before its properties: a literal that mentions none
// of them is one type in every instance of the alias, and a cycle through the alias is a cycle of instances.
function literalInstance(cx: Cx, scope: AliasScope, node: TypeNode & { kind: "TObject" }): ObjType {
  const entry = scope.entry;
  const keys: string[] = ["" + node.pos];
  for (let i = 0; i < entry.params.length; i++) {
    const p = entry.params[i];
    const a = scope.args[i];
    if (p !== undefined && a !== undefined && mentions(node, p.name)) keys.push(typeKey(a));
  }
  const key = keys.join(",");
  const known = entry.literals.get(key);
  if (known !== undefined) return known;
  const obj: ObjType = {
    id: cx.nextObjId,
    name: undefined,
    props: [],
    ready: false,
    aliases: [],
    nominal: false,
    base: undefined,
    typeArgs: [],
    generic: undefined,
  };
  cx.nextObjId += 1;
  entry.literals.set(key, obj);
  cx.aliasLiterals.set(obj.id, { scope: scope, node: node });
  resolveOrDefer(cx, {
    obj: obj,
    node: node,
    mod: entry.mod,
    params: scope.params,
    bases: [],
    baseObjs: [],
    dry: cx.dry !== 0,
    alias: scope,
  });
  return obj;
}

// Whether the type node refers to the type parameter name. tsc decides from the syntax in the same way
// (isTypeParameterPossiblyReferenced), so a reference through another alias counts.
function mentions(n: TypeNode, name: string): boolean {
  if (n.kind === "TRef") {
    if (n.qualifier === undefined && n.name === name) return true;
    for (const a of n.args ?? []) {
      if (mentions(a, name)) return true;
    }
    return false;
  }
  if (n.kind === "TArray") return mentions(n.elem, name);
  if (n.kind === "TMap") return mentions(n.key, name) || mentions(n.value, name);
  if (n.kind === "TIntersect") return mentions(n.left, name) || mentions(n.right, name);
  let parts: TypeNode[] = [];
  if (n.kind === "TTuple") parts = n.elems;
  if (n.kind === "TUnion") parts = n.types;
  if (n.kind === "TObject") {
    for (const p of n.props) parts.push(p.type);
  }
  if (n.kind === "TFunc") {
    for (const p of n.params) parts.push(p.type);
    parts.push(n.ret);
  }
  for (const p of parts) {
    if (mentions(p, name)) return true;
  }
  return false;
}

function classInstanceType(cx: Cx, entry: TypeEntry, own: ObjType, args: Type[], pos: number): Type {
  let isOwn = true;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const p = entry.params[i];
    if (a === undefined || p === undefined) continue;
    const m = a[0];
    if (a.length !== 1 || m === undefined || m.k !== "param" || m.param !== p) isOwn = false;
  }
  if (isOwn) return [{ k: "obj", obj: own }];
  let depth = 0;
  for (const a of args) depth = Math.max(depth, typeDepth(cx, a, new Map()));
  if (depth > MAX_INSTANCE_DEPTH) {
    report(cx, pos, "Type instantiation is excessively deep and possibly infinite.");
    return NEVER;
  }
  const keys: string[] = [];
  for (const a of args) keys.push(typeKey(a));
  const key = keys.join(",");
  const known = entry.instances.get(key);
  if (known !== undefined) return [{ k: "obj", obj: known }];
  for (const o of entry.instances.values()) {
    let same = true;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      const b = o.typeArgs[i];
      if (a === undefined || b === undefined || !typeEquals(a, b)) same = false;
    }
    if (same) {
      entry.instances.set(key, o);
      return [{ k: "obj", obj: o }];
    }
  }
  const names: string[] = [];
  for (const a of args) names.push(typeToShortString(a));
  const obj: ObjType = {
    id: cx.nextObjId,
    name: entry.decl.name + "<" + names.join(", ") + ">",
    props: [],
    ready: false,
    aliases: [],
    nominal: entry.isClass,
    base: undefined,
    typeArgs: args,
    generic: own,
  };
  cx.nextObjId += 1;
  entry.instances.set(key, obj);
  const bindings = new Map<string, Type>();
  for (let i = 0; i < entry.params.length; i++) {
    const p = entry.params[i];
    const a = args[i];
    if (p !== undefined && a !== undefined) bindings.set(p.name, a);
  }
  const node = entry.decl.type;
  if (node.kind === "TObject") {
    cx.pending.push({
      obj: obj,
      node: node,
      mod: entry.mod,
      params: bindings,
      bases: entry.decl.extends,
      baseObjs: [],
      dry: false,
      alias: undefined,
    });
  }
  const saved = cx.mod;
  const savedParams = cx.typeParams;
  const savedAlias = cx.alias;
  cx.mod = entry.mod;
  cx.typeParams = bindings;
  cx.alias = undefined;
  for (let i = 0; i < entry.decl.typeParams.length; i++) {
    const tp = entry.decl.typeParams[i];
    const a = args[i];
    const c = tp === undefined ? undefined : tp.constraint;
    if (c === undefined || a === undefined) continue;
    cx.constraints.push({ arg: a, constraint: resolveTypeNode(cx, c), pos: pos });
  }
  if (entry.base !== undefined) obj.base = resolveBase(cx, obj, entry.base);
  cx.mod = saved;
  cx.typeParams = savedParams;
  cx.alias = savedAlias;
  return [{ k: "obj", obj: obj }];
}

export function checkConstraints(cx: Cx): void {
  for (const c of cx.constraints) {
    if (satisfies(cx, c.arg, c.constraint)) continue;
    report(
      cx,
      c.pos,
      "Type '" + typeToString(c.arg) + "' does not satisfy the constraint '" + typeToString(c.constraint) +
        "'.",
    );
  }
}

export function satisfies(cx: Cx, t: Type, c: Type): boolean {
  for (const m of t) {
    if (assignable([m], c)) continue;
    if (m.k !== "obj" || !m.obj.nominal) return false;
    let found = false;
    for (const x of c) {
      if (x.k === "obj" && !x.obj.nominal && hasMembers(cx, m.obj, x.obj)) found = true;
    }
    if (!found) return false;
  }
  return true;
}

function hasMembers(cx: Cx, o: ObjType, shape: ObjType): boolean {
  const cls = classSymOf(cx, o);
  for (const p of shape.props) {
    const own = findProp(o, p.name);
    if (own !== undefined) {
      if (!typeEquals(own.type, p.type)) return false;
      continue;
    }
    const fn = cls === undefined ? undefined : findMethod(cls, p.name);
    const sig = p.type[0];
    if (fn === undefined || p.type.length !== 1 || sig === undefined || sig.k !== "fn") return false;
    if (fn.params.length - 1 !== sig.params.length || fn.rest !== sig.rest) return false;
    for (let i = 0; i < sig.params.length; i++) {
      const q = fn.params[i + 1];
      const s = sig.params[i];
      if (q === undefined || s === undefined || !typeEquals(q.declared, s.type)) return false;
      if (s.optional !== (i + 1 >= fn.required)) return false;
    }
    const r = fn.ret;
    const s = sig.ret;
    if (r === undefined || s === undefined ? r !== s : !typeEquals(r, s)) return false;
  }
  return true;
}

const MAX_INSTANCE_DEPTH = 20;

// The nesting depth of a type argument. A named instance adds the depth of its type arguments. A type
// literal of an alias instance adds the depth of the instance's arguments that it mentions, its
// aliasTypeArguments in tsc, because its properties are still unresolved while the alias is applied to
// its own instance, as in `type A<T> = { p: A<A<T>> } | null`. Any other anonymous object type adds the
// depth of its properties. seen holds the depth of each anonymous object type visited by id, 0 while
// visiting.
function typeDepth(cx: Cx, t: Type, seen: Map<number, number>): number {
  let d = 0;
  for (const m of t) {
    if (m.k === "arr") d = Math.max(d, 1 + typeDepth(cx, m.elem, seen));
    if (m.k === "map") d = Math.max(d, 1 + typeDepth(cx, m.key, seen), 1 + typeDepth(cx, m.value, seen));
    if (m.k === "fn") {
      for (const p of m.params) d = Math.max(d, 1 + typeDepth(cx, p.type, seen));
      if (m.ret !== undefined) d = Math.max(d, 1 + typeDepth(cx, m.ret, seen));
    }
    if (m.k === "obj") {
      for (const a of m.obj.typeArgs) d = Math.max(d, 1 + typeDepth(cx, a, seen));
      if (m.obj.name === undefined) {
        let own = seen.get(m.obj.id);
        if (own === undefined) {
          seen.set(m.obj.id, 0);
          own = 0;
          const lit = cx.aliasLiterals.get(m.obj.id);
          if (lit === undefined) {
            for (const p of m.obj.props) own = Math.max(own, 1 + typeDepth(cx, p.type, seen));
          } else {
            const params = lit.scope.entry.params;
            for (let i = 0; i < params.length; i++) {
              const p = params[i];
              const a = lit.scope.args[i];
              if (p !== undefined && a !== undefined && mentions(lit.node, p.name)) {
                own = Math.max(own, 1 + typeDepth(cx, a, seen));
              }
            }
          }
          seen.set(m.obj.id, own);
        }
        d = Math.max(d, own);
      }
    }
  }
  return d;
}

export function checkRestType(cx: Cx, t: Type, pos: number): void {
  const only = t[0];
  if (t.length !== 1 || only === undefined || only.k !== "arr") {
    report(cx, pos, "A rest parameter must be of an array type.");
  }
}

export function substitute(cx: Cx, t: Type, map: Map<number, Type>, pos: number): Type {
  const out = substType(cx, t, map, pos);
  resolvePending(cx);
  return out;
}

function substType(cx: Cx, t: Type, map: Map<number, Type>, pos: number): Type {
  let out: Type = NEVER;
  for (const m of t) out = union(out, substMember(cx, m, map, pos));
  return out;
}

function substMember(cx: Cx, m: Member, map: Map<number, Type>, pos: number): Type {
  if (m.k === "param") {
    const r = map.get(m.param.id);
    return r === undefined ? [m] : r;
  }
  if (m.k === "arr") {
    if (m.tuple === undefined) return arrayOf(substType(cx, m.elem, map, pos));
    const elems: Type[] = [];
    for (const e of m.tuple) elems.push(substType(cx, e, map, pos));
    return tupleOf(elems, m.readonly);
  }
  if (m.k === "map") {
    return [{
      k: "map",
      key: substType(cx, m.key, map, pos),
      value: substType(cx, m.value, map, pos),
      set: m.set,
    }];
  }
  if (m.k === "fn") {
    const params: FnParam[] = [];
    for (const p of m.params) {
      params.push({ name: p.name, type: substType(cx, p.type, map, pos), optional: p.optional });
    }
    return [{
      k: "fn",
      params: params,
      rest: m.rest,
      ret: m.ret === undefined ? undefined : substType(cx, m.ret, map, pos),
    }];
  }
  if (m.k === "obj" && m.obj.typeArgs.length > 0) {
    const own = m.obj.generic === undefined ? m.obj : m.obj.generic;
    const entry = cx.genericClasses.get(own.id);
    if (entry === undefined) return [m];
    const args: Type[] = [];
    for (const a of m.obj.typeArgs) args.push(substType(cx, a, map, pos));
    return classInstanceType(cx, entry, own, args, pos);
  }
  // A type literal of an alias body is instantiated through the alias instance with the substituted
  // arguments, so that it is the literal of that instance, and the instance exists with its name.
  const lit = m.k === "obj" ? cx.aliasLiterals.get(m.obj.id) : undefined;
  if (lit !== undefined) {
    const args: Type[] = [];
    for (const a of lit.scope.args) args.push(substType(cx, a, map, pos));
    aliasInstance(cx, lit.scope.entry, args, pos);
    // The declaration has reported the errors of the literal's properties.
    cx.dry += 1;
    const obj = literalInstance(cx, aliasScope(lit.scope.entry, args), lit.node);
    cx.dry -= 1;
    return [{ k: "obj", obj: obj }];
  }
  // Any other object literal type is instantiated by instantiating its properties, as tsc instantiates an
  // anonymous object type (getObjectTypeInstantiation). Only a type literal in a generic signature mentions a
  // type parameter, and it is not part of a cycle: a cycle goes through a named type or an alias body.
  if (m.k === "obj" && isTypeLiteral(m.obj) && mentionsParam([m])) {
    const props: Prop[] = [];
    for (const p of m.obj.props) {
      props.push({ name: p.name, type: substType(cx, p.type, map, pos), method: p.method });
    }
    const obj: ObjType = {
      id: cx.nextObjId,
      name: undefined,
      props: props,
      ready: true,
      aliases: [],
      nominal: false,
      base: undefined,
      typeArgs: [],
      generic: undefined,
    };
    cx.nextObjId += 1;
    return [{ k: "obj", obj: obj }];
  }
  return [m];
}

function isTypeLiteral(o: ObjType): boolean {
  return o.name === undefined && o.typeArgs.length === 0;
}

export function mentionsParam(t: Type): boolean {
  return mentionsParamIn(t, new Map<number, boolean>());
}

function mentionsParamIn(t: Type, seen: Map<number, boolean>): boolean {
  for (const m of t) {
    if (m.k === "param") return true;
    if (m.k === "arr" && mentionsParamIn(m.elem, seen)) return true;
    if (m.k === "map" && (mentionsParamIn(m.key, seen) || mentionsParamIn(m.value, seen))) return true;
    if (m.k === "fn") {
      if (m.ret !== undefined && mentionsParamIn(m.ret, seen)) return true;
      for (const p of m.params) {
        if (mentionsParamIn(p.type, seen)) return true;
      }
    }
    if (m.k === "obj") {
      for (const a of m.obj.typeArgs) {
        if (mentionsParamIn(a, seen)) return true;
      }
      if (isTypeLiteral(m.obj) && !seen.has(m.obj.id)) {
        seen.set(m.obj.id, true);
        for (const p of m.obj.props) {
          if (mentionsParamIn(p.type, seen)) return true;
        }
      }
    }
  }
  return false;
}

export function typeKey(t: Type): string {
  const parts: string[] = [];
  for (const m of t) {
    if (m.k === "param") parts.push("P" + m.param.id);
    else if (m.k === "obj") parts.push("O" + m.obj.id);
    else if (m.k === "arr") {
      const elems: string[] = [];
      for (const e of m.tuple ?? []) elems.push(typeKey(e));
      parts.push(
        m.tuple === undefined
          ? "A(" + typeKey(m.elem) + ")"
          : (m.readonly ? "R(" : "T(") + elems.join(",") + ")",
      );
    } else if (m.k === "map") {
      parts.push((m.set ? "S(" : "M(") + typeKey(m.key) + "," + typeKey(m.value) + ")");
    } else if (m.k === "fn") {
      const ps: string[] = [];
      for (const p of m.params) ps.push((p.optional ? "?" : "") + typeKey(p.type));
      parts.push(
        "F(" + ps.join(",") + (m.rest ? "..." : "") + ")" + (m.ret === undefined ? "V" : typeKey(m.ret)),
      );
    } else parts.push(typeToString([m]));
  }
  return parts.join("|");
}

function resolvePending(cx: Cx): void {
  const saved = cx.mod;
  const savedParams = cx.typeParams;
  for (let i = 0; i < cx.pending.length; i++) {
    const p = cx.pending[i];
    if (p === undefined) break;
    resolveProps(cx, p);
  }
  const done = new Map<number, boolean>();
  for (const p of cx.pending) inheritProps(cx, p, done);
  cx.mod = saved;
  cx.typeParams = savedParams;
  cx.pending = [];
}

function resolveProps(cx: Cx, p: PendingObj): void {
  const saved = cx.mod;
  const savedParams = cx.typeParams;
  const savedAlias = cx.alias;
  cx.mod = p.mod;
  cx.typeParams = p.params;
  cx.alias = p.alias;
  if (p.dry) cx.dry += 1;
  const names: string[] = [];
  for (const sig of p.node.props) {
    if (names.includes(sig.name)) {
      report(cx, sig.pos, "Duplicate identifier '" + sig.name + "'.");
      continue;
    }
    names.push(sig.name);
    p.obj.props.push({ name: sig.name, type: resolveTypeNode(cx, sig.type), method: sig.method });
  }
  for (const b of p.bases) {
    const t = resolveTypeNode(cx, b);
    const m = t[0];
    if (t.length !== 1 || m === undefined || m.k !== "obj" || m.obj.nominal) {
      report(
        cx,
        b.pos,
        "An interface can only extend an object type or intersection of object types with statically " +
          "known members.",
      );
    } else if (m.obj === p.obj) {
      report(cx, b.pos, "Type '" + p.obj.name + "' recursively references itself as a base type.");
    } else p.baseObjs.push({ obj: m.obj, pos: b.pos });
  }
  if (p.node.props.length === 0 && p.bases.length === 0 && !p.obj.nominal) {
    report(
      cx,
      p.node.pos,
      "object types without properties are not supported (tsc's '{}' accepts every value except null " +
        "and undefined)",
    );
  }
  p.obj.ready = true;
  if (p.dry) cx.dry -= 1;
  cx.mod = saved;
  cx.typeParams = savedParams;
  cx.alias = savedAlias;
}

function inheritProps(cx: Cx, p: PendingObj, done: Map<number, boolean>): void {
  if (done.has(p.obj.id)) return;
  done.set(p.obj.id, false);
  if (p.baseObjs.length > 0) inheritInterfaces(cx, p, done);
  else inheritClass(cx, p, done);
  done.set(p.obj.id, true);
}

// The properties of an interface are those of its bases and its own. As in tsc, a property that
// the interface declares again must have a type assignable to the one in the base (TS2430), and two
// bases must agree on the type of a property that they share (TS2320).
function inheritInterfaces(cx: Cx, p: PendingObj, done: Map<number, boolean>): void {
  cx.mod = p.mod;
  const slots: PropSlot[] = [];
  for (const b of p.baseObjs) {
    const base = b.obj;
    if (done.get(base.id) === false) {
      report(cx, b.pos, "Type '" + p.obj.name + "' recursively references itself as a base type.");
      continue;
    }
    for (const q of cx.pending) {
      if (q.obj === base) inheritProps(cx, q, done);
    }
    for (const bp of base.props) {
      const prev = slotOf(slots, bp.name);
      if (prev === undefined) {
        slots.push({ prop: bp, owner: base });
      } else if (!typeEquals(prev.prop.type, bp.type)) {
        report(
          cx,
          b.pos,
          "Interface '" + p.obj.name + "' cannot simultaneously extend types '" + prev.owner.name +
            "' and '" +
            base.name + "'. Named property '" + bp.name + "' of types '" + prev.owner.name + "' and '" +
            base.name + "' are not identical.",
        );
      }
    }
  }
  for (const own of p.obj.props) {
    const prev = slotOf(slots, own.name);
    if (prev === undefined) {
      slots.push({ prop: own, owner: p.obj });
      continue;
    }
    if (!assignable(own.type, prev.prop.type)) {
      let pos = p.node.pos;
      for (const sig of p.node.props) {
        if (sig.name === own.name) pos = sig.pos;
      }
      report(
        cx,
        pos,
        "Interface '" + p.obj.name + "' incorrectly extends interface '" + prev.owner.name +
          "'. Types of property '" + own.name + "' are incompatible.",
      );
    }
    prev.prop = own;
    prev.owner = p.obj;
  }
  const props: Prop[] = [];
  for (const slot of slots) props.push(slot.prop);
  p.obj.props = props;
}

interface PropSlot {
  prop: Prop;
  owner: ObjType;
}

function slotOf(slots: PropSlot[], name: string): PropSlot | undefined {
  for (const slot of slots) {
    if (slot.prop.name === name) return slot;
  }
  return undefined;
}

function inheritClass(cx: Cx, p: PendingObj, done: Map<number, boolean>): void {
  const base = p.obj.base;
  if (base === undefined) return;
  for (const q of cx.pending) {
    if (q.obj === base) inheritProps(cx, q, done);
  }
  cx.mod = p.mod;
  const props = base.props.slice();
  for (const prop of p.obj.props) {
    if (findProp(base, prop.name) === undefined) {
      props.push(prop);
      continue;
    }
    for (const sig of p.node.props) {
      if (sig.name !== prop.name) continue;
      report(
        cx,
        sig.pos,
        "redeclaring property '" + prop.name + "' of base class '" + base.name + "' is not supported yet",
      );
      break;
    }
  }
  p.obj.props = props;
}

export function resolveType(cx: Cx, t: TypeNode): Type {
  const out = resolveTypeNode(cx, t);
  resolvePending(cx);
  return out;
}

// `Set<T>` where the module declares no type named Set.
function builtinSet(cx: Cx, t: TypeNode & { kind: "TRef" }): Type {
  const arg = t.args?.[0];
  if (t.args?.length !== 1 || arg === undefined) {
    report(cx, t.pos, "Generic type 'Set<T>' requires 1 type argument(s).");
    return setOf(STRING);
  }
  const elem = resolveTypeNode(cx, arg);
  if (!typeEquals(elem, STRING) && !typeEquals(elem, NUMBER)) {
    report(
      cx,
      arg.pos,
      "Set elements must be of type 'string' or 'number' (got '" + typeToString(elem) + "')",
    );
    return setOf(STRING);
  }
  return setOf(elem);
}

function resolveTypeNode(cx: Cx, t: TypeNode): Type {
  if (t.kind === "TArray") {
    cx.arrayDepth += 1;
    const elem = resolveTypeNode(cx, t.elem);
    cx.arrayDepth -= 1;
    return arrayOf(elem);
  }
  if (t.kind === "TTuple") {
    cx.arrayDepth += 1;
    const elems: Type[] = [];
    for (const e of t.elems) elems.push(resolveTypeNode(cx, e));
    cx.arrayDepth -= 1;
    return tupleOf(elems, false);
  }
  if (t.kind === "TMap") {
    const key = resolveTypeNode(cx, t.key);
    cx.arrayDepth += 1;
    const value = resolveTypeNode(cx, t.value);
    cx.arrayDepth -= 1;
    if (!typeEquals(key, STRING) && !typeEquals(key, NUMBER)) {
      report(
        cx,
        t.key.pos,
        "Map keys must be of type 'string' or 'number' (got '" + typeToString(key) + "')",
      );
      return mapOf(STRING, value);
    }
    return mapOf(key, value);
  }
  if (t.kind === "TObject") {
    const a = cx.alias;
    if (a !== undefined) return [{ k: "obj", obj: literalInstance(cx, a, t) }];
    return [{ k: "obj", obj: newObjType(cx, undefined, t, false, []) }];
  }
  if (t.kind === "TFunc") {
    cx.arrayDepth += 1;
    const params: FnParam[] = [];
    let rest = false;
    for (const p of t.params) {
      const type = resolveTypeNode(cx, p.type);
      if (p.rest) checkRestType(cx, type, p.pos);
      rest = p.rest;
      // Only the type of a nested function declaration (declareNestedFunctions) has default values.
      const optional = p.optional || p.init !== undefined;
      params.push({
        name: p.name,
        type: optional ? union(type, UNDEFINED) : type,
        optional: optional || p.rest,
      });
      if (!optional && !p.rest) {
        for (const q of params) q.optional = false;
      }
    }
    const r = t.ret;
    const ret = r.kind === "TPrim" && r.name === "void" ? undefined : resolveTypeNode(cx, r);
    cx.arrayDepth -= 1;
    return [{ k: "fn", params: params, rest: rest, ret: ret }];
  }
  if (t.kind === "TRef") {
    let entry: TypeEntry | undefined = undefined;
    if (t.qualifier === undefined) {
      const param = cx.typeParams.get(t.name);
      if (param !== undefined) return param;
      entry = cx.mod.types.get(t.name);
      if (entry === undefined && t.name === "Array" && t.args !== undefined) {
        report(cx, t.pos, "'Array<T>' is not supported; write the array type as 'T[]'");
        return NUMBER;
      }
      if (entry === undefined && t.name === "Set") return builtinSet(cx, t);
      if (entry === undefined) {
        report(cx, t.pos, "Cannot find name '" + t.name + "'.");
        return NUMBER;
      }
    } else {
      const ns = cx.mod.top.names.get(t.qualifier);
      if (ns === undefined || ns.k !== "ns") {
        report(cx, t.pos, "Cannot find namespace '" + t.qualifier + "'.");
        return NUMBER;
      }
      const ex = ns.mod.exports.get(t.name);
      if (ex !== undefined && ex.type) entry = ex.mod.types.get(ex.local);
      if (entry === undefined) {
        report(cx, t.pos, "Namespace '\"" + ns.from + "\"' has no exported member '" + t.name + "'.");
        return NUMBER;
      }
    }
    if (entry.type !== undefined) return typeArgsApplied(cx, entry, t.name, t.args, t.pos);
    if (entry.resolving) {
      if (cx.arrayDepth > entry.depth) {
        report(
          cx,
          t.pos,
          "a type alias that refers to itself through an array or Map type is not supported yet",
        );
      } else {
        report(cx, entry.decl.pos, "Type alias '" + t.name + "' circularly references itself.");
      }
      entry.type = NUMBER;
      return NUMBER;
    }
    resolveEntry(cx, entry);
    return typeArgsApplied(cx, entry, t.name, t.args, t.pos);
  }
  if (t.kind === "TPrim") {
    if (t.name === "number") return NUMBER;
    if (t.name === "boolean") return BOOLEAN;
    if (t.name === "string") return STRING;
    if (t.name === "symbol") return SYMBOL;
    if (t.name === "undefined") return UNDEFINED;
    if (t.name === "null") return NULL;
    if (t.name === "unknown" || t.name === "any") return UNKNOWN;
    report(cx, t.pos, "'void' is only allowed as a return type");
    return NUMBER;
  }
  if (t.kind === "TStr") return strLit(t.value);
  if (t.kind === "TNum") return numLit(t.value);
  if (t.kind === "TBool") return boolLit(t.value);
  if (t.kind === "TIntersect") return resolveIntersection(cx, t);
  let out: Type = NEVER;
  for (const m of t.types) out = union(out, resolveTypeNode(cx, m));
  return out;
}

const INTERSECTION_FORM = "intersection types are supported only in the form 'T & { p: literal }', " +
  "which selects the members of the union T whose property p has that literal type";

function resolveIntersection(cx: Cx, t: TypeNode & { kind: "TIntersect" }): Type {
  const left = resolveTypeNode(cx, t.left);
  const right = t.right;
  if (right.kind !== "TObject") {
    report(cx, t.pos, INTERSECTION_FORM);
    return left;
  }
  const names: string[] = [];
  const seen = new Map<string, boolean>();
  const lits: Type[] = [];
  for (const sig of right.props) {
    if (sig.type.kind !== "TStr" && sig.type.kind !== "TNum" && sig.type.kind !== "TBool") {
      report(cx, sig.type.pos, INTERSECTION_FORM);
      return left;
    }
    if (seen.has(sig.name)) {
      report(cx, sig.pos, "Duplicate identifier '" + sig.name + "'.");
      return left;
    }
    seen.set(sig.name, true);
    names.push(sig.name);
    lits.push(resolveTypeNode(cx, sig.type));
  }
  let out: Type = NEVER;
  for (const m of left) {
    if (m.k !== "obj") {
      report(
        cx,
        t.left.pos,
        INTERSECTION_FORM + " (the left operand has the member '" + typeToString([m]) + "')",
      );
      return left;
    }
    let keep = true;
    for (let i = 0; i < names.length; i++) {
      const name = names[i];
      const lit = lits[i];
      if (name === undefined || lit === undefined) continue;
      const pt = earlyPropType(cx, m.obj, name);
      if (pt === undefined || !isLiteralType(pt)) {
        report(
          cx,
          t.left.pos,
          INTERSECTION_FORM + " (a member of the left operand has no property '" + name +
            "' of a literal type)",
        );
        return left;
      }
      if (!typeEquals(pt, lit)) keep = false;
    }
    if (keep) out = union(out, [m]);
  }
  if (out.length === 0) {
    report(cx, t.pos, "the intersection selects no member of the left operand (tsc gives it the type never)");
    return left;
  }
  return out;
}

function isLiteralType(t: Type): boolean {
  const m = t[0];
  if (t.length !== 1 || m === undefined) return false;
  return m.k === "bool" || ((m.k === "num" || m.k === "str") && m.lit !== undefined);
}

function earlyPropType(cx: Cx, o: ObjType, name: string): Type | undefined {
  if (o.ready) {
    const p = findProp(o, name);
    return p === undefined ? undefined : p.type;
  }
  for (const p of cx.pending) {
    if (p.obj !== o) continue;
    for (const sig of p.node.props) {
      if (sig.name !== name) continue;
      const k = sig.type.kind;
      if (k !== "TStr" && k !== "TNum" && k !== "TBool" && k !== "TRef") return undefined;
      const saved = cx.mod;
      cx.mod = p.mod;
      const out = resolveTypeNode(cx, sig.type);
      cx.mod = saved;
      return out;
    }
    return undefined;
  }
  return undefined;
}

export function layoutOf(cx: Cx, o: ObjType): Layout {
  if (o.nominal) {
    const cls = classSymOf(cx, o);
    if (cls === undefined) throw new Error("class '" + o.name + "' has no layout before its declaration");
    return cls.desc.layout;
  }
  return newLayout(o, "");
}

export function newLayout(o: ObjType, prefix: string): Layout {
  const fields: { name: string; rep: Rep }[] = [];
  const parts: string[] = [];
  for (const p of o.props) {
    const rep = repOfType(p.type);
    fields.push({ name: p.name, rep: rep });
    parts.push(p.name + ":" + rep);
  }
  return { id: prefix + parts.join(","), fields: fields, cls: undefined };
}

export function checkAssignable(cx: Cx, pos: number, s: Type, t: Type): void {
  if (assignable(s, t)) return;
  report(
    cx,
    pos,
    "Type '" + typeToString(s) + "' is not assignable to type '" + typeToString(t) + "'." +
      invarianceNote(s, t),
  );
}

export function invarianceNote(s: Type, t: Type): string {
  const a = s[0];
  const b = t[0];
  if (
    a !== undefined && b !== undefined && a.k === "obj" && b.k === "obj" && a.obj.generic !== undefined &&
    a.obj.generic === b.obj.generic
  ) {
    return " zelk requires the type arguments of instances of a generic class to be identical (tsc relates " +
      "them covariantly, which lets a write through one type break the other)";
  }
  if (nominalMismatch(s, t)) {
    return " zelk compares class types by name (tsc compares them by their members, so it can accept a " +
      "value that is not an instance of the class)";
  }
  if (tupleToUnionArray(s, t)) {
    return " zelk requires every element type of a tuple to be identical to the element type of the array " +
      "(tsc accepts the array of the union of the element types, which lets a write through the array put a " +
      "value of one element type in the position of another)";
  }
  if (!assignableCovariant(s, t)) return "";
  return " zelk requires corresponding properties to have identical types (tsc relates them covariantly, " +
    "which lets a write through one type break the other)";
}

// Whether s has a mutable tuple type and t an array type of the union of its element types.
function tupleToUnionArray(s: Type, t: Type): boolean {
  for (const m of s) {
    for (const x of t) {
      if (
        m.k === "arr" && x.k === "arr" && m.tuple !== undefined && !m.readonly && x.tuple === undefined &&
        typeEquals(m.elem, x.elem)
      ) {
        return true;
      }
    }
  }
  return false;
}

function nominalMismatch(s: Type, t: Type): boolean {
  for (const m of s) {
    if (m.k !== "obj") continue;
    let found = false;
    let nominal = m.obj.nominal;
    for (const x of t) {
      if (x.k !== "obj") continue;
      if (x.obj === m.obj) found = true;
      if (x.obj.nominal) nominal = true;
    }
    if (!found && nominal) return true;
  }
  return false;
}
