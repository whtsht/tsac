import { Expr } from "../ast.ts";
import {
  ClassDesc,
  elemRepOfType,
  elemValueRep,
  FuncSym,
  isNullableRep,
  Layout,
  LValue,
  orUndefinedRep,
  Rep,
  repOfType,
  TExpr,
  VarSym,
} from "../tir.ts";
import {
  findProp,
  hasMember,
  hasTuple,
  isNumberType,
  NUMBER,
  objToString,
  ObjType,
  STRING,
  Type,
  typeEquals,
  typeToString,
  UNDEFINED,
  union,
  widen,
} from "../types.ts";
import {
  acceptsUndefined,
  Checked,
  ClassSym,
  coerce,
  Cx,
  Env,
  errorResult,
  failed,
  NEVER,
  neverMessage,
  report,
  reportReceiver,
  unparen,
} from "./context.ts";
import {
  indexName,
  invalidateCall,
  invalidateElements,
  invalidateProperty,
  isDefinitelyAssigned,
  narrowRef,
  noteWrite,
  onlyArrayElem,
  readElement,
  Ref,
  refType,
  setKey,
  setVar,
  varType,
} from "./env.ts";
import { checkBinding, checkExpr, checkObjectOf, usedBeforeAssigned } from "./expr.ts";
import { uncapturedMessage } from "./closure.ts";
import {
  checkAccess,
  checkStaticRead,
  checkThis,
  checkThisPropRead,
  checkWritable,
  classNamed,
  classOf,
  findAccessor,
  findMethod,
  isThis,
  markAssigned,
} from "./class.ts";
import { recordCall } from "./call.ts";
import {
  closuresCrossed,
  isImported,
  lookup,
  namespaceMember,
  symbolMemberName,
  symbolVar,
} from "./names.ts";
import { layoutOf } from "./resolve.ts";

export function writableVar(cx: Cx, target: Expr): VarSym | undefined {
  if (target.kind !== "Ident") {
    report(cx, target.pos, "invalid assignment target");
    return undefined;
  }
  const crossed = closuresCrossed(cx, target.name);
  const b = lookup(cx, target.name);
  if (b === undefined) {
    report(cx, target.pos, "Cannot find name '" + target.name + "'.");
    return undefined;
  }
  if (isImported(cx, target.name)) {
    report(cx, target.pos, "Cannot assign to '" + target.name + "' because it is an import.");
    return undefined;
  }
  if (b.k === "func") {
    report(cx, target.pos, "Cannot assign to '" + target.name + "' because it is a function.");
    return undefined;
  }
  if (b.k === "ns") {
    report(cx, target.pos, "Cannot assign to '" + target.name + "' because it is an import.");
    return undefined;
  }
  if (b.k === "class") {
    report(cx, target.pos, "Cannot assign to '" + target.name + "' because it is a class.");
    return undefined;
  }
  const sym = b.sym;
  const message = uncapturedMessage(cx, sym, crossed, target.name);
  if (message !== undefined) {
    report(cx, target.pos, message);
    return undefined;
  }
  if (!sym.ready) {
    report(cx, target.pos, "Block-scoped variable '" + target.name + "' used before its declaration.");
    return undefined;
  }
  if (sym.isTopLevel && cx.func !== undefined && !sym.isConst) {
    report(cx, target.pos, "referencing top-level 'let' variables from functions is not supported yet");
    return undefined;
  }
  if (sym.isConst) {
    report(cx, target.pos, "Cannot assign to '" + target.name + "' because it is a constant.");
    return undefined;
  }
  cx.assigned.set("" + sym.declPos, true);
  if (crossed > 0) cx.closureAssigned.set("" + sym.declPos, true);
  if (sym.isTopLevel && cx.closures.length > 0) sym.global = true;
  return sym;
}

interface Target {
  k: "lv";
  lv: LValue;
  declared: Type;
  current: Type;
  sym: VarSym | undefined;
  ref: Ref | undefined;
  init: string | undefined;
}

// An assignment target that is an accessor property: the assignment calls its 'set' accessor.
export interface Setter {
  k: "setter";
  fn: FuncSym;
  recv: TExpr;
  cls: ClassDesc;
}

// `obj[X]` where X is a constant of type symbol is the property '[X]' of obj, which a class declares with
// the computed name [X].
export function symbolElement(cx: Cx, e: Expr & { kind: "Index" }): (Expr & { kind: "Member" }) | undefined {
  const i = unparen(e.index);
  const sym = i.kind === "Ident" ? symbolVar(cx, i.name) : undefined;
  if (i.kind !== "Ident" || sym === undefined) return undefined;
  return { kind: "Member", object: e.object, name: symbolMemberName(cx, sym, i.pos), pos: e.pos };
}

export function checkTarget(cx: Cx, target: Expr, env: Env, reads: boolean): Target | Setter | undefined {
  if (target.kind === "Index") {
    const m = symbolElement(cx, target);
    return m === undefined ? elementTarget(cx, target, env) : checkTarget(cx, m, env, reads);
  }
  if (target.kind === "Member") {
    if (classNamed(cx, target.object) !== undefined) {
      report(cx, target.pos, "assigning a static property is not supported yet");
      return undefined;
    }
    const obj = checkObjectOf(cx, target.object, env);
    if (failed(obj)) return undefined;
    if (obj.rep === "arr" && target.name === "length") {
      if (reportReceiver(cx, obj, target.pos)) return undefined;
      if (hasTuple(obj.ty)) {
        report(cx, target.pos, "assignment to 'length' is not supported on a tuple (it changes the length)");
        return undefined;
      }
      const elem = onlyArrayElem(obj.ty);
      if (elem === undefined || !acceptsUndefined(elem)) {
        report(
          cx,
          target.pos,
          "assignment to 'length' is only supported on arrays whose element type includes undefined " +
            "(a larger length creates holes, which read as undefined)",
        );
        return undefined;
      }
      return {
        k: "lv",
        lv: { k: "arrlen", arr: obj.e },
        declared: NUMBER,
        current: NUMBER,
        sym: undefined,
        ref: narrowRef(cx, target, env),
        init: undefined,
      };
    }
    if ((obj.rep === "str" && target.name === "length") || (obj.rep === "map" && target.name === "size")) {
      report(cx, target.pos, "Cannot assign to '" + target.name + "' because it is a read-only property.");
      return undefined;
    }
    const cls = classOf(cx, obj.ty);
    if (cls !== undefined && findAccessor(cls, target.name) !== undefined) {
      return setterOf(cx, target, obj, cls, env);
    }
    if (
      cls !== undefined && (!checkAccess(cx, cls, target.name, target.name, target.pos) ||
        !checkWritable(cx, cls, target))
    ) return undefined;
    const found = propertyOf(cx, obj, target, obj.ty);
    if (found === undefined) return undefined;
    if (!found.uniform) {
      report(
        cx,
        target.pos,
        "assignment to property '" + target.name + "' of type '" + typeToString(obj.ty) + "' is not " +
          "supported: its type differs among the members, so a write could make an object's property " +
          "disagree with the member it was created as",
      );
      return undefined;
    }
    const ref = narrowRef(cx, target, env);
    const ofThis = cx.ctor !== undefined && isThis(target.object);
    if (ofThis && reads) checkThisPropRead(cx, env, target.name, target.pos);
    return {
      k: "lv",
      lv: { k: "prop", obj: obj.e, layout: found.layout, name: target.name, rep: found.rep },
      declared: found.type,
      current: ref === undefined ? found.type : refType(env, ref),
      sym: undefined,
      ref: ref,
      init: ofThis ? target.name : undefined,
    };
  }
  const sym = writableVar(cx, target);
  if (sym === undefined) return undefined;
  if (reads && !isDefinitelyAssigned(env, sym)) {
    report(cx, target.pos, usedBeforeAssigned(sym.name));
    return undefined;
  }
  return {
    k: "lv",
    lv: { k: "var", sym: sym },
    declared: sym.declared,
    current: varType(env, sym),
    sym: sym,
    ref: undefined,
    init: undefined,
  };
}

function setterOf(
  cx: Cx,
  target: Expr & { kind: "Member" },
  obj: Checked,
  cls: ClassSym,
  env: Env,
): Setter | undefined {
  const fn = findMethod(cls, "set " + target.name);
  if (fn === undefined) {
    report(cx, target.pos, "Cannot assign to '" + target.name + "' because it is a read-only property.");
    return undefined;
  }
  if (!checkAccess(cx, cls, "set " + target.name, target.name, target.pos)) return undefined;
  if (cx.ctor !== undefined && isThis(target.object)) checkThis(cx, env, target.pos);
  recordCall(cx, fn, target.pos);
  return { k: "setter", fn: fn, recv: obj.e, cls: cls.desc };
}

// A read of an accessor property calls its 'get' accessor, like a method call.
function getterOf(cx: Cx, e: Expr & { kind: "Member" }, obj: Checked, cls: ClassSym, env: Env): Checked {
  const fn = findMethod(cls, "get " + e.name);
  if (fn === undefined) {
    report(
      cx,
      e.pos,
      "property '" + e.name + "' has a 'set' accessor but no 'get' accessor (reading it gives undefined; " +
        "not supported)",
    );
    return errorResult();
  }
  if (!checkAccess(cx, cls, "get " + e.name, e.name, e.pos)) return errorResult();
  if (cx.ctor !== undefined && isThis(e.object)) checkThis(cx, env, e.pos);
  recordCall(cx, fn, e.pos);
  invalidateCall(cx, env, fn);
  const ty = fn.ret === undefined ? NEVER : fn.ret;
  return {
    e: { k: "method", fn: fn, args: [obj.e], cls: cls.desc, possibleCallees: [], direct: undefined },
    ty: ty,
    rep: repOfType(fn.ret),
  };
}

function elementTarget(cx: Cx, target: Expr & { kind: "Index" }, env: Env): Target | undefined {
  const obj = checkExpr(cx, target.object, env, false);
  const index = checkExpr(cx, target.index, env, false);
  if (failed(obj) || failed(index)) return undefined;
  if (reportReceiver(cx, obj, target.pos)) return undefined;
  const elem = onlyArrayElem(obj.ty);
  if (obj.rep !== "arr" || elem === undefined) {
    const what = obj.rep === "arr" ? "a union of array types" : "type '" + typeToString(widen(obj.ty)) + "'";
    report(cx, target.pos, "assignment to elements of " + what + " is not supported");
    return undefined;
  }
  if (hasTuple(obj.ty)) {
    report(
      cx,
      target.pos,
      "assignment to elements of a tuple is not supported (zelk keeps the type of each position of a tuple)",
    );
    return undefined;
  }
  if (!isNumberType(index.ty)) {
    report(cx, target.index.pos, "an index must be of type 'number' (got '" + typeToString(index.ty) + "')");
    return undefined;
  }
  if (!acceptsUndefined(elem)) {
    report(
      cx,
      target.pos,
      "assignment to elements is only supported on arrays whose element type includes undefined " +
        "(an assignment past the end creates holes, which read as undefined)",
    );
    return undefined;
  }
  const ref = narrowRef(cx, target, env);
  return {
    k: "lv",
    lv: { k: "elem", elem: elemRepOfType(elem), arr: obj.e, index: index.e },
    declared: elem,
    current: ref === undefined ? elem : refType(env, ref),
    sym: undefined,
    ref: ref,
    init: undefined,
  };
}

export function afterAssign(cx: Cx, env: Env, target: Target, t: Type): void {
  if (target.lv.k === "prop") invalidateProperty(cx, env, target.lv.name);
  if (target.lv.k === "elem" || target.lv.k === "arrlen") {
    invalidateProperty(cx, env, "length");
    invalidateElements(cx, env);
  }
  if (target.sym !== undefined) {
    setVar(env, target.sym, t);
    noteWrite(cx, target.sym, t);
  } else if (target.ref !== undefined) setKey(env, target.ref.key, t);
  if (target.init !== undefined) markAssigned(env, target.init);
}

interface FoundProp {
  layout: Layout | undefined;
  type: Type;
  rep: Rep;
  uniform: boolean;
}

function tagged(rep: Rep): boolean {
  return rep === "val" || isNullableRep(rep);
}

function objsOf(t: Type): ObjType[] {
  const objs: ObjType[] = [];
  for (const m of t) {
    if (m.k === "obj") objs.push(m.obj);
  }
  return objs;
}

function propertyOf(cx: Cx, obj: Checked, e: Expr & { kind: "Member" }, shown: Type): FoundProp | undefined {
  if (reportReceiver(cx, obj, e.pos)) return undefined;
  if (hasMember(obj.ty, "param")) {
    report(cx, e.pos, "Property '" + e.name + "' does not exist on type '" + typeToString(shown) + "'.");
    return undefined;
  }
  const objs = objsOf(obj.ty);
  if (objs.length === 0 || objs.length !== obj.ty.length) {
    report(
      cx,
      e.pos,
      "property '" + e.name + "' is not supported on type '" + typeToString(widen(obj.ty)) + "'",
    );
    return undefined;
  }
  let type: Type = NEVER;
  let first: Type | undefined = undefined;
  let uniform = true;
  let rep: Rep | undefined = undefined;
  for (const o of objs) {
    const p = findProp(o, e.name);
    if (p === undefined) {
      const owner = hasMember(shown, "param")
        ? typeToString(shown)
        : objs.length === 1
        ? objToString(o)
        : typeToString(obj.ty);
      report(cx, e.pos, "Property '" + e.name + "' does not exist on type '" + owner + "'.");
      return undefined;
    }
    const r = repOfType(p.type);
    if (rep !== undefined && rep !== r && tagged(rep) && tagged(r)) rep = "val";
    else if (rep !== undefined && rep !== r) {
      report(
        cx,
        e.pos,
        "property '" + e.name + "' of type '" + typeToString(obj.ty) + "' is not supported: its types in " +
          "the members have different C representations",
      );
      return undefined;
    } else rep = r;
    if (first === undefined) first = p.type;
    else if (!typeEquals(first, p.type)) uniform = false;
    type = union(type, p.type);
  }
  const only = objs.length === 1 ? objs[0] : undefined;
  return {
    layout: only === undefined ? undefined : layoutOf(cx, only),
    type: type,
    rep: rep === undefined ? "f64" : rep,
    uniform: uniform,
  };
}

export function checkMember(cx: Cx, e: Expr & { kind: "Member" }, env: Env): Checked {
  const ns = namespaceMember(cx, e);
  if (ns.isNamespace) {
    const b = ns.binding;
    const nsName = e.object;
    if (b === undefined || nsName.kind !== "Ident") return errorResult();
    return checkBinding(cx, b, nsName.name + "." + e.name, true, e.pos, env);
  }
  const cls = classNamed(cx, e.object);
  if (cls !== undefined) return checkStaticRead(cx, e, cls, env);
  const obj = checkObjectOf(cx, e.object, env);
  if (failed(obj)) return errorResult();
  return memberOf(cx, e, obj, env);
}

export function withConstraints(obj: Checked): Checked {
  if (!hasMember(obj.ty, "param")) return obj;
  let ty: Type = NEVER;
  for (const m of obj.ty) {
    const c = m.k === "param" ? m.param.constraint : undefined;
    ty = union(ty, c === undefined ? [m] : c);
  }
  return { e: obj.e, ty: ty, rep: repOfType(ty) };
}

export function memberOf(cx: Cx, e: Expr & { kind: "Member" }, given: Checked, env: Env): Checked {
  const obj = withConstraints(given);
  const isLength = (obj.rep === "str" || obj.rep === "arr") && e.name === "length";
  if (isLength || (obj.rep === "map" && e.name === "size")) {
    if (reportReceiver(cx, obj, e.pos)) return errorResult();
    const ref = narrowRef(cx, e, env);
    const ty = ref === undefined ? NUMBER : refType(env, ref);
    if (ty.length === 0) {
      report(cx, e.pos, neverMessage("'" + e.name + "'"));
      return errorResult();
    }
    let node: TExpr = { k: "mapfn", fn: "size", args: [obj.e], stringKeys: false };
    if (obj.rep === "str") node = { k: "strlen", e: obj.e };
    else if (obj.rep === "arr") node = { k: "arrlen", e: obj.e };
    return { e: node, ty: ty, rep: "f64" };
  }
  if (obj.rep === "sym" && e.name === "description") {
    if (reportReceiver(cx, obj, e.pos)) return errorResult();
    return { e: { k: "symfn", fn: "description", args: [obj.e] }, ty: union(STRING, UNDEFINED), rep: "nstr" };
  }
  const cls = classOf(cx, obj.ty);
  if (cls !== undefined && findAccessor(cls, e.name) !== undefined) return getterOf(cx, e, obj, cls, env);
  if (cls !== undefined && findMethod(cls, e.name) !== undefined) {
    report(cx, e.pos, "methods cannot be used as values (not supported yet); call the method instead");
    return errorResult();
  }
  if (cls !== undefined && !checkAccess(cx, cls, e.name, e.name, e.pos)) return errorResult();
  const found = propertyOf(cx, obj, e, given.ty);
  if (found === undefined) return errorResult();
  if (cx.ctor !== undefined && isThis(e.object)) checkThisPropRead(cx, env, e.name, e.pos);
  const ref = narrowRef(cx, e, env);
  const ty = ref === undefined ? found.type : refType(env, ref);
  if (ty.length === 0) {
    report(cx, e.pos, neverMessage("'" + e.name + "'"));
    return errorResult();
  }
  const declRep = found.rep;
  const read: TExpr = { k: "prop", obj: obj.e, layout: found.layout, name: e.name, rep: declRep };
  const rep = repOfType(ty);
  return { e: coerce({ e: read, ty: ty, rep: declRep }, rep), ty: ty, rep: rep };
}

// ECMA-262 StringGetOwnProperty, typed as tsc does under noUncheckedIndexedAccess.
function checkStringElement(cx: Cx, e: Expr & { kind: "Index" }, obj: Checked, index: Checked): Checked {
  if (!isNumberType(index.ty)) {
    report(cx, e.index.pos, "an index must be of type 'number' (got '" + typeToString(index.ty) + "')");
    return errorResult();
  }
  const ty = union(STRING, UNDEFINED);
  const read: TExpr = { k: "strfn", fn: "element", args: [obj.e, index.e] };
  return { e: read, ty: ty, rep: repOfType(ty) };
}

export function checkIndex(cx: Cx, e: Expr & { kind: "Index" }, env: Env): Checked {
  const m = symbolElement(cx, e);
  if (m !== undefined) return checkMember(cx, m, env);
  const obj = checkExpr(cx, e.object, env, false);
  const index = checkExpr(cx, e.index, env, false);
  if (failed(obj) || failed(index)) return errorResult();
  if (reportReceiver(cx, obj, e.pos)) return errorResult();
  if (obj.rep === "str") return checkStringElement(cx, e, obj, index);
  const found = obj.rep === "arr" ? readElement(obj.ty, indexName(cx, e.index)) : undefined;
  if (found === undefined || typeof found === "string") {
    report(
      cx,
      e.pos,
      found ?? "element access on type '" + typeToString(widen(obj.ty)) + "' is not supported",
    );
    return errorResult();
  }
  if (!isNumberType(index.ty)) {
    report(cx, e.index.pos, "an index must be of type 'number' (got '" + typeToString(index.ty) + "')");
    return errorResult();
  }
  const ref = narrowRef(cx, e, env);
  const own = found.partial ? union(found.ty, UNDEFINED) : found.ty;
  const ty = ref === undefined ? own : refType(env, ref);
  if (ty.length === 0) {
    report(cx, e.pos, neverMessage("the element"));
    return errorResult();
  }
  const elemRep = found.rep;
  if (acceptsUndefined(ty)) {
    const read: TExpr = { k: "index", elem: elemRep, arr: obj.e, index: index.e, checked: false };
    const rep = repOfType(ty);
    return { e: coerce({ e: read, ty: ty, rep: orUndefinedRep(elemRep) }, rep), ty: ty, rep: rep };
  }
  const read: TExpr = { k: "index", elem: elemRep, arr: obj.e, index: index.e, checked: true };
  const rep = repOfType(ty);
  return { e: coerce({ e: read, ty: ty, rep: elemValueRep(elemRep) }, rep), ty: ty, rep: rep };
}
