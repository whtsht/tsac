// Property and element accesses, and assignment targets.

import { Expr } from "../ast.ts";
import { Layout, LValue, Rep, repOfType, TExpr, VarSym } from "../tir.ts";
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
  describes,
  invalidateProperty,
  narrowRef,
  onlyArrayElem,
  Ref,
  refType,
  setKey,
  setVar,
  soundType,
  trustedVarType,
  UNTRUSTED_ELEMENT,
  UNTRUSTED_LENGTH,
  UNTRUSTED_NARROWING,
  UNTRUSTED_SIZE,
  untrustedNarrowing,
} from "./env.ts";
import { checkExpr } from "./expr.ts";
import { isImported, lookup } from "./names.ts";
import { layoutOf } from "./resolve.ts";

export function writableVar(cx: Cx, target: Expr): VarSym | undefined {
  if (target.kind !== "Ident") {
    report(cx, target.pos, "invalid assignment target");
    return undefined;
  }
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
  const sym = b.sym;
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
  return sym;
}

// The target of an assignment or update: the location, its declared type, its narrowed type before
// the assignment, and the variable or the property reference whose narrowing the assignment replaces
interface Target {
  lv: LValue;
  declared: Type;
  current: Type;
  sym: VarSym | undefined;
  ref: Ref | undefined;
}

// For a property, the object expression is checked here, before the assigned value, as JavaScript
// evaluates it first
export function checkTarget(cx: Cx, target: Expr, env: Env): Target | undefined {
  if (target.kind === "Index") {
    report(cx, target.pos, "assignment to elements is not supported yet");
    return undefined;
  }
  if (target.kind === "Member") {
    const obj = checkExpr(cx, target.object, env, false);
    if (failed(obj)) return undefined;
    if (obj.rep === "arr" && target.name === "length") {
      report(
        cx,
        target.pos,
        "assignment to 'length' is not supported (it can create holes or remove elements)",
      );
      return undefined;
    }
    if ((obj.rep === "str" && target.name === "length") || (obj.rep === "map" && target.name === "size")) {
      report(cx, target.pos, "Cannot assign to '" + target.name + "' because it is a read-only property.");
      return undefined;
    }
    const found = propertyOf(cx, obj, target);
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
    return {
      lv: { k: "prop", obj: obj.e, layout: found.layout, name: target.name, rep: found.rep },
      declared: found.type,
      current: ref === undefined ? found.type : refType(env, ref),
      sym: undefined,
      ref: ref,
    };
  }
  const sym = writableVar(cx, target);
  if (sym === undefined) return undefined;
  const current = trustedVarType(cx, env, sym, target.pos);
  if (current === undefined) return undefined;
  return {
    lv: { k: "var", sym: sym },
    declared: sym.declared,
    current: current,
    sym: sym,
    ref: undefined,
  };
}

export function afterAssign(cx: Cx, env: Env, target: Target, t: Type): void {
  if (target.lv.k === "prop") invalidateProperty(cx, env, target.lv.name);
  if (target.sym !== undefined) setVar(env, target.sym, t);
  else if (target.ref !== undefined) setKey(env, target.ref.key, t);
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

function propertyOf(cx: Cx, obj: Checked, e: Expr & { kind: "Member" }): FoundProp | undefined {
  const recvErr = receiverError(obj);
  if (recvErr !== undefined) {
    report(cx, e.pos, recvErr);
    return undefined;
  }
  const objs: ObjType[] = [];
  for (const m of obj.ty) {
    if (m.k === "obj") objs.push(m.obj);
  }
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
      const owner = objs.length === 1 ? objToString(o) : typeToString(obj.ty);
      report(cx, e.pos, "Property '" + e.name + "' does not exist on type '" + owner + "'.");
      return undefined;
    }
    const r = repOfType(p.type);
    if (rep !== undefined && rep !== r) {
      report(
        cx,
        e.pos,
        "property '" + e.name + "' of type '" + typeToString(obj.ty) + "' is not supported: its types in " +
          "the members have different C representations",
      );
      return undefined;
    }
    rep = r;
    if (first === undefined) first = p.type;
    else if (!typeEquals(first, p.type)) uniform = false;
    type = union(type, p.type);
  }
  const only = objs.length === 1 ? objs[0] : undefined;
  return {
    layout: only === undefined ? undefined : layoutOf(only),
    type: type,
    rep: rep === undefined ? "f64" : rep,
    uniform: uniform,
  };
}

// How the caller uses a property or element that it reads. tsc's narrowed type of the reference
// need not describe the value (see Env.sound); the read is accepted regardless for
// - "tag": an operand of ===, !== or typeof, which uses only the run-time tag and payload;
// - "branch": a condition whose value only selects a branch, for a property stored as a C bool. The
//   branch reads the actual value, and the sound narrowing of each branch follows that value. An
//   element read after a call is not accepted this way: the call may have removed it, so it may be
//   undefined.
export type ReadUse = "value" | "tag" | "branch";

// obj.name. tsc keeps the narrowing of `o.p` after calls and after writes through other references
// to the object, which can change the property; the read relies on the sound type instead (see
// Env.sound). It is accepted when tsc's type contains the sound type, or as ReadUse describes.
export function checkMember(cx: Cx, e: Expr & { kind: "Member" }, env: Env, use: ReadUse): Checked {
  const obj = checkExpr(cx, e.object, env, false);
  if (failed(obj)) return errorResult();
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
    if (use !== "tag" && ref !== undefined && !describes(ty, soundType(env, ref))) {
      report(
        cx,
        e.pos,
        untrustedNarrowing("'" + e.name + "'", ty, isLength ? UNTRUSTED_LENGTH : UNTRUSTED_SIZE),
      );
      return errorResult();
    }
    let node: TExpr = { k: "mapfn", fn: "size", args: [obj.e], stringKeys: false };
    if (obj.rep === "str") node = { k: "strlen", e: obj.e };
    else if (obj.rep === "arr") node = { k: "arrlen", e: obj.e };
    return { e: node, ty: ty, rep: "f64" };
  }
  const found = propertyOf(cx, obj, e);
  if (found === undefined) return errorResult();
  const ref = narrowRef(cx, e, env);
  const ty = ref === undefined ? found.type : refType(env, ref);
  if (ty.length === 0) {
    report(cx, e.pos, neverMessage("'" + e.name + "'"));
    return errorResult();
  }
  const sound = ref === undefined ? found.type : soundType(env, ref);
  const declRep = found.rep;
  const read: TExpr = { k: "prop", obj: obj.e, layout: found.layout, name: e.name, rep: declRep };
  if (use === "tag" || (use === "branch" && declRep === "bool")) return { e: read, ty: ty, rep: declRep };
  if (!describes(ty, sound)) {
    report(cx, e.pos, untrustedNarrowing("a property", ty, UNTRUSTED_NARROWING));
    return errorResult();
  }
  const rep = repOfType(sound);
  // A tagged property whose sound type has a single representation is read unboxed
  if (declRep === "val" && rep !== "val") return { e: { k: "unbox", rep: rep, e: read }, ty: ty, rep: rep };
  return { e: read, ty: ty, rep: declRep };
}

// a[i] reads an element of type T | undefined (noUncheckedIndexedAccess), or the narrowed type of
// the element reference. tsc keeps the narrowing of an element after a push, which can add the
// element: a narrowed type is trusted only when the element exists (the type excludes undefined;
// elements are never replaced, and the sound narrowing that the element exists is discarded by pop
// and by calls, which can remove it) or when it covers every element type, or as ReadUse describes.
export function checkIndex(cx: Cx, e: Expr & { kind: "Index" }, env: Env, use: ReadUse): Checked {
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
  const elemRep = repOfType(elem);
  const sound = ref === undefined ? ty : soundType(env, ref);
  // unknown absorbs undefined, so an element of type unknown may also not exist. A push can add the
  // element with any value of the element type, which the sound narrowing does not follow.
  if (hasMember(sound, "undef") || hasMember(sound, "unknown")) {
    if (use !== "tag" && !describes(ty, union(elem, UNDEFINED))) {
      const reason = hasMember(ty, "undef") || hasMember(ty, "unknown")
        ? "tsc keeps this type even after the element is added, so it does not describe the value"
        : UNTRUSTED_ELEMENT;
      report(cx, e.pos, untrustedNarrowing("an element", ty, reason));
      return errorResult();
    }
    return {
      e: { k: "index", elem: elemRep, arr: obj.e, index: index.e, checked: false },
      ty: ty,
      rep: "val",
    };
  }
  const read: TExpr = { k: "index", elem: elemRep, arr: obj.e, index: index.e, checked: true };
  if (use !== "tag" && !describes(ty, sound)) {
    report(cx, e.pos, untrustedNarrowing("an element", ty, UNTRUSTED_NARROWING));
    return errorResult();
  }
  const rep = repOfType(sound);
  if (elemRep === "val" && rep !== "val") return { e: { k: "unbox", rep: rep, e: read }, ty: ty, rep: rep };
  return { e: read, ty: ty, rep: elemRep };
}
