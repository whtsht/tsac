// Property and element accesses, and assignment targets.

import { Expr } from "../ast.ts";
import {
  elemRepOfType,
  elemValueRep,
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
  isNumberType,
  NUMBER,
  objToString,
  ObjType,
  Type,
  typeEquals,
  typeToString,
  UNDEFINED,
  union,
  widen,
} from "../types.ts";
import {
  Checked,
  coerce,
  Cx,
  Env,
  errorResult,
  failed,
  NEVER,
  neverMessage,
  receiverError,
  report,
} from "./context.ts";
import {
  invalidateElements,
  invalidateProperty,
  isDefinitelyAssigned,
  narrowRef,
  onlyArrayElem,
  Ref,
  refType,
  setKey,
  setVar,
  varType,
} from "./env.ts";
import { checkBinding, checkExpr, checkObjectOf, usedBeforeAssigned } from "./expr.ts";
import { uncapturedMessage } from "./closure.ts";
import {
  checkStaticRead,
  checkThisPropRead,
  classNamed,
  classOf,
  findMethod,
  isThis,
  markAssigned,
} from "./class.ts";
import { closuresCrossed, isImported, lookup, namespaceMember } from "./names.ts";
import { layoutOf } from "./resolve.ts";
import { checkCovariantAccess } from "./variance.ts";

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
  // The C function of an arrow function in the top-level code writes top-level variables as globals
  if (sym.isTopLevel && cx.closures.length > 0) sym.global = true;
  return sym;
}

// The target of an assignment or update: the location, its declared type, its narrowed type before
// the assignment, the variable or the property reference whose narrowing the assignment replaces, and,
// in a constructor, the name of the property of `this` that the assignment initializes
interface Target {
  lv: LValue;
  declared: Type;
  current: Type;
  sym: VarSym | undefined;
  ref: Ref | undefined;
  init: string | undefined;
}

// For a property, the object expression is checked here, before the assigned value, as JavaScript
// evaluates it first. reads tells whether the assignment reads the target first (a compound assignment
// or an update).
export function checkTarget(cx: Cx, target: Expr, env: Env, reads: boolean): Target | undefined {
  if (target.kind === "Index") return elementTarget(cx, target, env);
  if (target.kind === "Member") {
    if (classNamed(cx, target.object) !== undefined) {
      report(cx, target.pos, "assigning a static property is not supported yet");
      return undefined;
    }
    const obj = checkObjectOf(cx, target.object, env);
    if (failed(obj)) return undefined;
    if (obj.rep === "arr" && target.name === "length") {
      const recvErr = receiverError(obj);
      if (recvErr !== undefined) {
        report(cx, target.pos, recvErr);
        return undefined;
      }
      const elem = onlyArrayElem(obj.ty);
      if (elem === undefined || !holesAllowed(elem)) {
        report(
          cx,
          target.pos,
          "assignment to 'length' is only supported on arrays whose element type includes undefined " +
            "(a larger length creates holes, which read as undefined)",
        );
        return undefined;
      }
      return {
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
    const found = propertyOf(cx, obj, target, obj.ty);
    if (found === undefined) return undefined;
    checkCovariantAccess(cx, target.object, objsOf(obj.ty), target.name, true, target.pos);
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
    lv: { k: "var", sym: sym },
    declared: sym.declared,
    current: varType(env, sym),
    sym: sym,
    ref: undefined,
    init: undefined,
  };
}

// Whether an array with this element type may have holes: assignments to its elements and its length
// and new Array(len) are accepted. A hole reads as undefined, which unknown absorbs.
export function holesAllowed(elem: Type): boolean {
  return hasMember(elem, "undef") || hasMember(elem, "unknown");
}

// a[i] = v on an array whose element type includes undefined. The array and the index are checked
// here, before the value, as JavaScript evaluates them first.
function elementTarget(cx: Cx, target: Expr & { kind: "Index" }, env: Env): Target | undefined {
  const obj = checkExpr(cx, target.object, env, false);
  const index = checkExpr(cx, target.index, env, false);
  if (failed(obj) || failed(index)) return undefined;
  const recvErr = receiverError(obj);
  if (recvErr !== undefined) {
    report(cx, target.pos, recvErr);
    return undefined;
  }
  const elem = onlyArrayElem(obj.ty);
  if (obj.rep !== "arr" || elem === undefined) {
    const what = obj.rep === "arr" ? "a union of array types" : "type '" + typeToString(widen(obj.ty)) + "'";
    report(cx, target.pos, "assignment to elements of " + what + " is not supported");
    return undefined;
  }
  if (!isNumberType(index.ty)) {
    report(cx, target.index.pos, "an index must be of type 'number' (got '" + typeToString(index.ty) + "')");
    return undefined;
  }
  if (!holesAllowed(elem)) {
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
    // The write can reach an element of any array, or remove elements and append holes
    invalidateProperty(cx, env, "length");
    invalidateElements(cx, env);
  }
  if (target.sym !== undefined) setVar(env, target.sym, t);
  else if (target.ref !== undefined) setKey(env, target.ref.key, t);
  if (target.init !== undefined) markAssigned(env, target.init);
}

// Property `name` of obj, whose type is not a string or an array: the layout to access it through
// (undefined for a union of object types), the union of its types in the members, its representation,
// which every member must share, and whether its type is identical in every member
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

// shown is the type of the object before withConstraints, which diagnostics print as tsc does
function propertyOf(cx: Cx, obj: Checked, e: Expr & { kind: "Member" }, shown: Type): FoundProp | undefined {
  const recvErr = receiverError(obj);
  if (recvErr !== undefined) {
    report(cx, e.pos, recvErr);
    return undefined;
  }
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
    // A property stored as a tagged value in some members and as a nullable pointer in others, or as
    // nullable pointers of different kinds, is read as a tagged value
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

// obj.name. The type is the narrowed type of the reference `obj.name` (see Env.vars).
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

// A value of a type parameter has the properties of the parameter's constraint
export function withConstraints(obj: Checked): Checked {
  if (!hasMember(obj.ty, "param")) return obj;
  let ty: Type = NEVER;
  for (const m of obj.ty) {
    const c = m.k === "param" ? m.param.constraint : undefined;
    ty = union(ty, c === undefined ? [m] : c);
  }
  return { e: obj.e, ty: ty, rep: repOfType(ty) };
}

// obj.name when obj is the checked object of e
export function memberOf(cx: Cx, e: Expr & { kind: "Member" }, given: Checked, env: Env): Checked {
  const obj = withConstraints(given);
  const isLength = (obj.rep === "str" || obj.rep === "arr") && e.name === "length";
  if (isLength || (obj.rep === "map" && e.name === "size")) {
    const recvErr = receiverError(obj);
    if (recvErr !== undefined) {
      report(cx, e.pos, recvErr);
      return errorResult();
    }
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
  const cls = classOf(cx, obj.ty);
  if (cls !== undefined && findMethod(cls, e.name) !== undefined) {
    report(cx, e.pos, "methods cannot be used as values (not supported yet); call the method instead");
    return errorResult();
  }
  const found = propertyOf(cx, obj, e, given.ty);
  if (found === undefined) return errorResult();
  checkCovariantAccess(cx, e.object, objsOf(obj.ty), e.name, false, e.pos);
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

// a[i] reads an element of type T | undefined (noUncheckedIndexedAccess), or the narrowed type of
// the element reference. A narrowed type without undefined means that the element exists. The
// narrowing is discarded by element and length assignments, fill and pop, which replace or remove
// elements, by push, which adds them, and by calls, which can do any of these.
export function checkIndex(cx: Cx, e: Expr & { kind: "Index" }, env: Env): Checked {
  const obj = checkExpr(cx, e.object, env, false);
  const index = checkExpr(cx, e.index, env, false);
  if (failed(obj) || failed(index)) return errorResult();
  const recvErr = receiverError(obj);
  if (recvErr !== undefined) {
    report(cx, e.pos, recvErr);
    return errorResult();
  }
  if (obj.rep === "str") {
    report(cx, e.pos, "element access on strings is not supported yet");
    return errorResult();
  }
  const elem = onlyArrayElem(obj.ty);
  if (obj.rep !== "arr" || elem === undefined) {
    const what = obj.rep === "arr" ? "a union of array types" : "type '" + typeToString(widen(obj.ty)) + "'";
    report(cx, e.pos, "element access on " + what + " is not supported");
    return errorResult();
  }
  if (!isNumberType(index.ty)) {
    report(cx, e.index.pos, "an index must be of type 'number' (got '" + typeToString(index.ty) + "')");
    return errorResult();
  }
  const ref = narrowRef(cx, e, env);
  const ty = ref === undefined ? union(elem, UNDEFINED) : refType(env, ref);
  if (ty.length === 0) {
    report(cx, e.pos, neverMessage("the element"));
    return errorResult();
  }
  const elemRep = elemRepOfType(elem);
  // unknown absorbs undefined, so an element of type unknown may also not exist
  if (hasMember(ty, "undef") || hasMember(ty, "unknown")) {
    const read: TExpr = { k: "index", elem: elemRep, arr: obj.e, index: index.e, checked: false };
    const rep = repOfType(ty);
    return { e: coerce({ e: read, ty: ty, rep: orUndefinedRep(elemRep) }, rep), ty: ty, rep: rep };
  }
  const read: TExpr = { k: "index", elem: elemRep, arr: obj.e, index: index.e, checked: true };
  const rep = repOfType(ty);
  return { e: coerce({ e: read, ty: ty, rep: elemValueRep(elemRep) }, rep), ty: ty, rep: rep };
}
