import { CHAIN_BASE, Expr } from "../ast.ts";
import {
  baseRep,
  CmpOp,
  hasSideEffect,
  isNullableRep,
  Rep,
  repOfType,
  TExpr,
  truthyKinds,
  VarSym,
} from "../tir.ts";
import {
  assignable,
  assignmentReduced,
  BOOLEAN,
  boolLit,
  canBeFalsy,
  canBeTruthy,
  equalityComparable,
  hasMember,
  narrowByTruthiness,
  Narrowing,
  NULL,
  removeNullish,
  SYMBOL,
  Type,
  typeEquals,
  typeofImplied,
  typeToString,
  UNDEFINED,
  union,
} from "../types.ts";
import { writableVar } from "./access.ts";
import { contextSensitive, rejectUnknown } from "./call.ts";
import {
  arityOk,
  Binding,
  Checked,
  ClassSym,
  coerce,
  coerceTo,
  CondResult,
  condTest,
  Cx,
  Env,
  errorResult,
  failed,
  NEVER,
  NO_NARROWING,
  report,
  unparen,
} from "./context.ts";
import {
  applyNarrowing,
  assignEnv,
  bothNarrowing,
  cloneEnv,
  deadEnv,
  joinEnvs,
  narrowIn,
  narrowRef,
  noteWrite,
  refNarrowing,
  replaceChainBase,
  setVar,
} from "./env.ts";
import { checkExpr, checkValue } from "./expr.ts";
import { lookup, newVarSym } from "./names.ts";

function anyAssignsTo(es: Expr[], name: string): boolean {
  for (const e of es) {
    if (assignsTo(e, name)) return true;
  }
  return false;
}

function assignsTo(e: Expr, name: string): boolean {
  switch (e.kind) {
    case "Num":
    case "Null":
    case "Str":
    case "Regex":
    case "Bool":
    case "Ident":
    case "Checked":
      return false;
    case "Paren":
      return assignsTo(e.expr, name);
    case "ArrayLit":
      return anyAssignsTo(e.elems, name);
    case "ObjectLit":
      for (const p of e.props) {
        if (assignsTo(p.value, name)) return true;
      }
      return false;
    case "Unary":
      return assignsTo(e.operand, name);
    case "Update":
      return (e.target.kind === "Ident" && e.target.name === name) || assignsTo(e.target, name);
    case "Binary":
      return assignsTo(e.left, name) || assignsTo(e.right, name);
    case "Assign":
      return (e.target.kind === "Ident" ? e.target.name === name : assignsTo(e.target, name)) ||
        assignsTo(e.value, name);
    case "Call":
      return assignsTo(e.callee, name) || anyAssignsTo(e.args, name);
    case "New":
      return anyAssignsTo(e.args, name);
    case "Member":
      return assignsTo(e.object, name);
    case "Index":
      return assignsTo(e.object, name) || assignsTo(e.index, name);
    case "As":
    case "NonNull":
    case "AsConst":
    case "InstanceOf":
    case "Spread":
    case "ArrayRest":
      return assignsTo(e.expr, name);
    case "OptChain":
      return assignsTo(e.object, name) || assignsTo(e.rest, name);
    case "Cond":
      return assignsTo(e.cond, name) || assignsTo(e.then, name) || assignsTo(e.else, name);
    case "Arrow":
      return false;
  }
}

function notType(t: Type): Type {
  const truthy = canBeTruthy(t);
  const falsy = canBeFalsy(t);
  if (truthy && !falsy) return boolLit(false);
  if (falsy && !truthy) return boolLit(true);
  return BOOLEAN;
}

export function condAsValue(cx: Cx, e: Expr, env: Env, expected?: Type): Checked {
  const c = condValue(cx, e, env, expected);
  return { e: c.e, ty: c.ty, rep: c.rep };
}

export function condValue(cx: Cx, e: Expr, env: Env, expected?: Type): CondResult {
  const c = checkCond(cx, e, env, expected);
  assignEnv(env, joinEnvs([c.t, c.f]));
  return c;
}

function typeofComparison(e: Expr & { kind: "Binary" }): { operand: Expr; name: string } | undefined {
  const l = unparen(e.left);
  const r = unparen(e.right);
  if (l.kind === "Unary" && l.op === "typeof" && r.kind === "Str") {
    return { operand: l.operand, name: r.value };
  }
  if (r.kind === "Unary" && r.op === "typeof" && l.kind === "Str") {
    return { operand: r.operand, name: l.value };
  }
  return undefined;
}

function checkEquality(cx: Cx, e: Expr & { kind: "Binary" }, env: Env): CondResult {
  const l = checkExpr(cx, e.left, env, false);
  const mark = cx.invalidations;
  const r = checkExpr(cx, e.right, env, false);
  const leftSettled = cx.invalidations === mark;
  const tc = typeofComparison(e);
  // A symbol is equal only to itself, so comparing it with an unknown value, as in `e === PATH_ERROR` for
  // the value of a catch clause, tests the identity of the boxed values.
  if (tc === undefined && !typeEquals(l.ty, SYMBOL) && !typeEquals(r.ty, SYMBOL)) {
    rejectUnknown(cx, l.ty, e.left.pos, "comparing");
    rejectUnknown(cx, r.ty, e.right.pos, "comparing");
  }
  if (!equalityComparable(l.ty, r.ty)) {
    report(
      cx,
      e.pos,
      "This comparison appears to be unintentional because the types '" + typeToString(l.ty) + "' and '" +
        typeToString(r.ty) + "' have no overlap.",
    );
  } else if (hasMember(l.ty, "map") && hasMember(r.ty, "map")) {
    report(cx, e.pos, "comparing Maps is not supported");
  }
  if (tc !== undefined) return checkTypeofEquality(cx, e, env, l, r, tc.operand, tc.name);
  const isEq = e.op === "===";
  const t = cloneEnv(env);
  const f = cloneEnv(env);
  let n = NO_NARROWING;
  const lr = narrowRef(cx, e.left, env);
  if (lr !== undefined && !assignsTo(e.right, lr.sym.name)) {
    narrowIn(t, lr, { k: "eq", value: r.ty, isEq: isEq }, leftSettled);
    narrowIn(f, lr, { k: "eq", value: r.ty, isEq: !isEq }, leftSettled);
    n = refNarrowing(lr, { k: "eq", value: r.ty, isEq: isEq });
  }
  const rr = narrowRef(cx, e.right, env);
  if (rr !== undefined) {
    narrowIn(t, rr, { k: "eq", value: l.ty, isEq: isEq }, true);
    narrowIn(f, rr, { k: "eq", value: l.ty, isEq: !isEq }, true);
    n = bothNarrowing(n, refNarrowing(rr, { k: "eq", value: l.ty, isEq: isEq }));
  }
  narrowChainByEquality(cx, e.left, r.ty, isEq, env, { t: t, f: f }, leftSettled);
  narrowChainByEquality(cx, e.right, l.ty, isEq, env, { t: t, f: f }, true);
  return { e: equalityExpr(isEq ? "===" : "!==", l, r), ty: BOOLEAN, rep: "bool", t: t, f: f, n: n };
}

function checkTypeofEquality(
  cx: Cx,
  e: Expr & { kind: "Binary" },
  env: Env,
  l: Checked,
  r: Checked,
  operand: Expr,
  name: string,
): CondResult {
  const isEq = e.op === "===";
  const t = cloneEnv(env);
  const f = cloneEnv(env);
  let n = NO_NARROWING;
  const ref = narrowRef(cx, operand, env);
  if (ref !== undefined && hasMember(ref.declared, "unknown") && typeofImplied(name) === undefined) {
    report(
      cx,
      e.pos,
      "narrowing a value of type 'unknown' by typeof '" + name + "' is not supported " +
        "(tsc narrows it to a type zelk cannot represent)",
    );
  } else if (ref !== undefined && hasMember(ref.declared, "param")) {
    report(cx, e.pos, "narrowing a value of a type parameter by typeof is not supported yet");
  } else if (ref !== undefined) {
    narrowIn(t, ref, { k: "typeof", name: name, isEq: isEq }, true);
    narrowIn(f, ref, { k: "typeof", name: name, isEq: !isEq }, true);
    n = refNarrowing(ref, { k: "typeof", name: name, isEq: isEq });
  }
  const target = l.e.k === "typeof" ? l.e.e : r.e.k === "typeof" ? r.e.e : l.e;
  const test: TExpr = { k: "typeis", e: target, name: name };
  return { e: isEq ? test : { k: "not", e: test }, ty: BOOLEAN, rep: "bool", t: t, f: f, n: n };
}

// `x instanceof C` is OrdinaryHasInstance (ECMA-262 7.3.21): whether C.prototype is on the prototype chain
// of x, which is whether the class of x is C or derives from C. It narrows x as TypeScript does.
export function checkInstanceOf(cx: Cx, e: Expr & { kind: "InstanceOf" }, env: Env): CondResult {
  const l = checkExpr(cx, e.expr, env, false);
  const b = lookup(cx, e.cls);
  let cls: ClassSym | undefined = undefined;
  if (b === undefined) {
    report(cx, e.pos, "Cannot find name '" + e.cls + "'.");
  } else if (b.k !== "class") {
    report(cx, e.pos, "The right-hand side of an 'instanceof' expression must be a class.");
  } else if (b.cls.typeParams.length > 0) {
    report(cx, e.pos, "instanceof with the generic class '" + e.cls + "' is not supported yet");
  } else {
    cls = b.cls;
  }
  if (!failed(l) && !hasObjectLike(l.ty)) {
    report(
      cx,
      e.expr.pos,
      "The left-hand side of an 'instanceof' expression must be of type 'any', an object type or a type " +
        "parameter.",
    );
  }
  const t = cloneEnv(env);
  const f = cloneEnv(env);
  let n = NO_NARROWING;
  const ref = narrowRef(cx, e.expr, env);
  if (cls !== undefined && ref !== undefined) {
    if (hasMember(ref.declared, "param")) {
      report(cx, e.pos, "narrowing a value of a type parameter by instanceof is not supported yet");
    } else {
      narrowIn(t, ref, { k: "instanceof", cls: cls.obj, isEq: true }, true);
      narrowIn(f, ref, { k: "instanceof", cls: cls.obj, isEq: false }, true);
      n = refNarrowing(ref, { k: "instanceof", cls: cls.obj, isEq: true });
    }
  }
  if (cls === undefined || failed(l)) {
    return { e: { k: "bool", v: false }, ty: BOOLEAN, rep: "bool", t: t, f: f, n: n };
  }
  return { e: { k: "instanceof", e: l.e, cls: cls.desc }, ty: BOOLEAN, rep: "bool", t: t, f: f, n: n };
}

export function isArrayIsArray(cx: Cx, e: Expr & { kind: "Call" }): boolean {
  const c = e.callee;
  return c.kind === "Member" && c.name === "isArray" && c.object.kind === "Ident" &&
    c.object.name === "Array" &&
    lookup(cx, "Array") === undefined;
}

// `Array.isArray(x)` is IsArray (ECMA-262 7.2.2). zelk has no proxies, so it is whether x is an array. Its
// declaration in lib.es5.d.ts is the type guard `arg is any[]`.
function checkIsArray(cx: Cx, e: Expr & { kind: "Call" }, env: Env): CondResult {
  const t = cloneEnv(env);
  const f = cloneEnv(env);
  let n = NO_NARROWING;
  const arg = e.args[0];
  if (!arityOk(cx, e.pos, e.args.length, 1, 1) || arg === undefined) {
    return { e: { k: "bool", v: false }, ty: BOOLEAN, rep: "bool", t: t, f: f, n: n };
  }
  const l = checkExpr(cx, arg, env, false);
  const ref = narrowRef(cx, arg, env);
  if (ref !== undefined) {
    const unsupported = unsupportedByIsArray(ref.declared);
    if (unsupported !== undefined) {
      report(cx, e.pos, "narrowing a value of type '" + unsupported + "' by Array.isArray is not supported");
    } else {
      narrowIn(t, ref, { k: "isarray", isEq: true }, true);
      narrowIn(f, ref, { k: "isarray", isEq: false }, true);
      n = refNarrowing(ref, { k: "isarray", isEq: true });
    }
  }
  if (failed(l)) return { e: { k: "bool", v: false }, ty: BOOLEAN, rep: "bool", t: t, f: f, n: n };
  return { e: { k: "isarray", e: l.e }, ty: BOOLEAN, rep: "bool", t: t, f: f, n: n };
}

// tsc narrows these members to an intersection with any[] (or any[] itself), which zelk cannot represent.
function unsupportedByIsArray(declared: Type): string | undefined {
  for (const m of declared) {
    if (m.k === "unknown" || m.k === "param" || m.k === "obj" || m.k === "map" || m.k === "fn") {
      return typeToString([m]);
    }
  }
  return undefined;
}

function hasObjectLike(t: Type): boolean {
  for (const m of t) {
    if (m.k === "obj" || m.k === "unknown" || m.k === "param") return true;
  }
  return false;
}

function nullishConstant(r: Checked): string | undefined {
  const m = r.ty[0];
  if (r.ty.length !== 1 || m === undefined || hasSideEffect(r.e)) return undefined;
  return m.k === "undef" || m.k === "null" ? m.k : undefined;
}

export function equalityExpr(op: CmpOp, l: Checked, r: Checked): TExpr {
  let test: TExpr | undefined = undefined;
  const lc = nullishConstant(l);
  const rc = nullishConstant(r);
  if (rc === "undef" || lc === "undef") test = { k: "isundef", e: rc === "undef" ? l.e : r.e };
  else if (rc === "null" || lc === "null") test = { k: "isnull", e: rc === "null" ? l.e : r.e };
  if (test === undefined) {
    if (l.rep === r.rep) return { k: "cmp", op: op, l: l.e, r: r.e, rep: l.rep };
    if (baseRep(l.rep) === baseRep(r.rep) && (isNullableRep(l.rep) || isNullableRep(r.rep))) {
      return { k: "cmp", op: op, l: l.e, r: r.e, rep: isNullableRep(l.rep) ? l.rep : r.rep };
    }
    return { k: "cmp", op: op, l: coerce(l, "val"), r: coerce(r, "val"), rep: "val" };
  }
  return op === "===" ? test : { k: "not", e: test };
}

function nullishSyntaxError(e: Expr): string | undefined {
  let u = e;
  while (u.kind === "Paren" || u.kind === "As" || u.kind === "NonNull" || u.kind === "AsConst") u = u.expr;
  switch (u.kind) {
    case "Call":
    case "Member":
    case "Index":
    case "OptChain":
      return undefined;
    case "Ident":
      return u.name === "undefined" ? "This expression is always nullish." : undefined;
    case "Null":
      return "This expression is always nullish.";
    case "Binary":
      if (u.op === "??" || u.op === "||" || u.op === "&&") return undefined;
      break;
    case "Assign":
      if (u.op === "=") return nullishSyntaxError(u.value);
      if (u.op === "&&=" || u.op === "||=" || u.op === "??=") return undefined;
      break;
    case "Cond": {
      const err = nullishSyntaxError(u.then);
      return err === nullishSyntaxError(u.else) ? err : undefined;
    }
  }
  return "Right operand of ?? is unreachable because the left operand is never nullish.";
}

interface CoalesceParts {
  l: Checked;
  nonNull: Env;
  nullish: Env;
}

function coalesceLeft(cx: Cx, e: Expr & { kind: "Binary" }, env: Env): CoalesceParts {
  const err = nullishSyntaxError(e.left);
  if (err !== undefined) report(cx, e.left.pos, err);
  const l = checkExpr(cx, e.left, env, false);
  rejectUnknown(cx, l.ty, e.left.pos, "'??' on");
  const nonNull = cloneEnv(env);
  const nullish = cloneEnv(env);
  const ref = narrowRef(cx, e.left, env);
  if (ref !== undefined) {
    narrowIn(nonNull, ref, { k: "eq", value: UNDEFINED, isEq: false }, true);
    narrowIn(nonNull, ref, { k: "eq", value: NULL, isEq: false }, true);
    narrowIn(nullish, ref, { k: "eq", value: union(NULL, UNDEFINED), isEq: true }, true);
  }
  return { l: l, nonNull: nonNull, nullish: nullish };
}

function coalesceResult(l: Checked, r: Checked): Checked {
  if (!hasMember(l.ty, "undef") && !hasMember(l.ty, "null")) return l;
  const ty = union(removeNullish(l.ty), r.ty);
  const rep = repOfType(ty);
  return { e: { k: "coalesce", l: l.e, r: coerce(r, rep), rep: rep }, ty: ty, rep: rep };
}

// As tsc's getContextualTypeForBinaryOperand, the right operand of `||` without a contextual type of its own is
// contextually typed by the type of the left operand, and the result is the union of both sides. An expected
// type is a requirement in zelk, so the left type goes only to an operand that needs it to have a type.
function rightContext(right: Expr, left: Type): Type | undefined {
  return takesContext(right) ? left : undefined;
}

// tsc's isContextSensitive, which also holds for an empty array here, and a `new` whose type arguments can come
// from the contextual type.
function takesContext(e: Expr): boolean {
  const u = unparen(e);
  if (contextSensitive(u)) return true;
  if (u.kind === "Cond") return takesContext(u.then) || takesContext(u.else);
  if (u.kind === "New") return u.typeArgs === undefined;
  if (u.kind === "ArrayLit") {
    for (const x of u.elems) {
      if (takesContext(x)) return true;
    }
  }
  if (u.kind === "ObjectLit") {
    for (const p of u.props) {
      if (takesContext(p.value)) return true;
    }
  }
  return false;
}

export function checkCoalesce(
  cx: Cx,
  e: Expr & { kind: "Binary" },
  env: Env,
  expected: Type | undefined,
): Checked {
  const p = coalesceLeft(cx, e, env);
  const ctx = expected === undefined ? removeNullish(p.l.ty) : expected;
  const r = checkValue(cx, e.right, p.nullish, ctx);
  assignEnv(env, joinEnvs([p.nonNull, p.nullish]));
  return coalesceResult(p.l, r);
}

// Binds name in a new scope to a new constant variable that holds the value of r, with type ty in env.
function bindTemp(cx: Cx, name: string, r: Checked, ty: Type, env: Env, pos: number): VarSym {
  const sym = newVarSym(cx, name, true, false, pos);
  sym.cname = "v_tmp_" + sym.id;
  sym.declared = r.ty;
  sym.ready = true;
  setVar(env, sym, ty);
  const names = new Map<string, Binding>();
  names.set(name, { k: "var", sym: sym });
  cx.scope = { names: names, parent: cx.scope };
  return sym;
}

// An optional chain binds the value of its object to a variable, which rest reads with null and undefined
// removed from its type, and short-circuits to undefined when the value is null or undefined, as
// TypeScript's ES2020 transform lowers it.
export function checkOptChain(cx: Cx, e: Expr & { kind: "OptChain" }, env: Env): Checked {
  const object = checkExpr(cx, e.object, env, false);
  if (failed(object)) return errorResult();
  rejectUnknown(cx, object.ty, e.object.pos, "'?.' on");
  const outer = cx.scope;
  const nonNull = cloneEnv(env);
  const sym = bindTemp(cx, CHAIN_BASE, object, removeNullish(object.ty), nonNull, e.pos);
  const r = checkExpr(cx, e.rest, nonNull, true);
  cx.scope = outer;
  const isUndef = hasMember(object.ty, "undef");
  const isNull = hasMember(object.ty, "null");
  const init = coerceTo(object, object.ty);
  if (!isUndef && !isNull) {
    assignEnv(env, nonNull);
    return { e: { k: "let", sym: sym, init: init, body: r.e }, ty: r.ty, rep: r.rep };
  }
  assignEnv(env, joinEnvs([cloneEnv(env), nonNull]));
  const v: TExpr = { k: "var", sym: sym };
  const undefTest: TExpr = { k: "isundef", e: v };
  const nullTest: TExpr = { k: "isnull", e: v };
  const test: TExpr = isUndef && isNull
    ? { k: "or", l: undefTest, r: nullTest }
    : isUndef
    ? undefTest
    : nullTest;
  const ty = union(r.ty, UNDEFINED);
  const rep = r.rep === "void" ? "void" : repOfType(ty);
  const undef: Checked = { e: { k: "undef" }, ty: UNDEFINED, rep: "val" };
  const skipped = rep === "void" ? undef.e : coerce(undef, rep);
  const body: TExpr = { k: "cond", cond: test, then: skipped, els: coerce(r, rep), rep: rep };
  return { e: { k: "let", sym: sym, init: init, body: body }, ty: ty, rep: rep };
}

// Whether evaluating e twice is the same as evaluating it once: TypeScript's isSimpleCopiableExpression.
function isSimpleCopiable(e: Expr): boolean {
  return e.kind === "Ident" || e.kind === "Num" || e.kind === "Str" || e.kind === "Bool" || e.kind === "Null";
}

// `t ??= v` is `t ?? (t = v)`, and `||=` and `&&=` likewise, as TypeScript's ES2021 transform lowers them.
// The object and the index of t are evaluated once: one that is not simple to copy is held in a variable.
export function checkLogicalAssign(cx: Cx, e: Expr & { kind: "Assign" }, env: Env): Checked {
  const op = e.op === "&&=" ? "&&" : e.op === "||=" ? "||" : "??";
  const outer = cx.scope;
  const temps: { sym: VarSym; init: TExpr }[] = [];
  let target = e.target;
  if ((target.kind === "Member" || target.kind === "Index") && !isSimpleCopiable(target.object)) {
    const o = checkExpr(cx, target.object, env, false);
    if (failed(o)) return errorResult();
    temps.push({ sym: bindTemp(cx, "?.object", o, o.ty, env, e.pos), init: coerceTo(o, o.ty) });
    const object: Expr = { kind: "Ident", name: "?.object", pos: target.object.pos };
    target = target.kind === "Member"
      ? { kind: "Member", object: object, name: target.name, pos: target.pos }
      : { kind: "Index", object: object, index: target.index, pos: target.pos };
  }
  if (target.kind === "Index" && !isSimpleCopiable(target.index)) {
    const i = checkExpr(cx, target.index, env, false);
    if (failed(i)) return errorResult();
    temps.push({ sym: bindTemp(cx, "?.index", i, i.ty, env, e.pos), init: coerceTo(i, i.ty) });
    const index: Expr = { kind: "Ident", name: "?.index", pos: target.index.pos };
    target = { kind: "Index", object: target.object, index: index, pos: target.pos };
  }
  const assign: Expr = { kind: "Assign", op: "=", target: target, value: e.value, pos: e.pos };
  const r = checkValue(
    cx,
    { kind: "Binary", op: op, left: target, right: assign, pos: e.pos },
    env,
    undefined,
  );
  cx.scope = outer;
  let out = r.e;
  for (let i = temps.length - 1; i >= 0; i--) {
    const t = temps[i];
    if (t !== undefined) out = { k: "let", sym: t.sym, init: t.init, body: out };
  }
  return { e: out, ty: r.ty, rep: r.rep };
}

// A chain whose value is not undefined has an object that is neither null nor undefined, and so does
// each chain nested in it, as in `a?.b?.c`.
function narrowChainObject(cx: Cx, e: Expr, env: Env, into: Env, settled: boolean): void {
  let cur = unparen(e);
  while (cur.kind === "OptChain" || cur.kind === "Member" || cur.kind === "Index") {
    if (cur.kind === "OptChain") {
      const ref = narrowRef(cx, cur.object, env);
      if (ref !== undefined) {
        narrowIn(into, ref, { k: "eq", value: UNDEFINED, isEq: false }, settled);
        narrowIn(into, ref, { k: "eq", value: NULL, isEq: false }, settled);
      }
      const plain = replaceChainBase(cur.rest, cur.object);
      if (plain === undefined) return;
      cur = plain;
    } else {
      cur = cur.object;
    }
  }
}

// `chain === other` shows that the chain is not undefined when other cannot be undefined, and
// `chain !== undefined` shows it too.
function narrowChainByEquality(
  cx: Cx,
  chain: Expr,
  other: Type,
  isEq: boolean,
  env: Env,
  envs: { t: Env; f: Env },
  settled: boolean,
): void {
  if (!hasMember(other, "undef")) narrowChainObject(cx, chain, env, isEq ? envs.t : envs.f, settled);
  else if (typeEquals(other, UNDEFINED)) narrowChainObject(cx, chain, env, isEq ? envs.f : envs.t, settled);
}

export function checkConditional(
  cx: Cx,
  e: Expr & { kind: "Cond" },
  env: Env,
  expected: Type | undefined,
): Checked {
  const c = checkCond(cx, e.cond, env);
  const a = checkValue(cx, e.then, c.t, expected);
  const b = checkValue(cx, e.else, c.f, expected);
  assignEnv(env, joinEnvs([c.t, c.f]));
  const ty = union(a.ty, b.ty);
  const rep = repOfType(ty);
  return {
    e: { k: "cond", cond: condTest(c), then: coerce(a, rep), els: coerce(b, rep), rep: rep },
    ty: ty,
    rep: rep,
  };
}

function checkCoalesceCond(cx: Cx, e: Expr & { kind: "Binary" }, env: Env): CondResult {
  const p = coalesceLeft(cx, e, env);
  const b = checkCond(cx, e.right, p.nullish);
  const r = coalesceResult(p.l, { e: b.e, ty: b.ty, rep: b.rep });
  return {
    e: r.e,
    ty: r.ty,
    rep: r.rep,
    t: joinEnvs([p.nonNull, b.t]),
    f: joinEnvs([p.nonNull, b.f]),
    n: NO_NARROWING,
  };
}

function checkAssignCond(cx: Cx, e: Expr & { kind: "Assign" }, env: Env): CondResult {
  const sym = writableVar(cx, e.target);
  const c = checkCond(cx, e.value, env);
  if (sym === undefined) return { e: { k: "num", v: 0 }, ty: NEVER, rep: "f64", t: c.t, f: c.f, n: c.n };
  if (!assignable(c.ty, sym.declared)) {
    report(
      cx,
      e.value.pos,
      "Type '" + typeToString(c.ty) + "' is not assignable to type '" + typeToString(sym.declared) + "'.",
    );
  }
  const reduced = assignmentReduced(sym.declared, c.ty);
  setVar(c.t, sym, narrowByTruthiness(reduced, true));
  setVar(c.f, sym, narrowByTruthiness(reduced, false));
  noteWrite(cx, sym, reduced);
  return {
    e: {
      k: "assign",
      target: { k: "var", sym: sym },
      value: coerceTo({ e: c.e, ty: c.ty, rep: c.rep }, sym.declared),
    },
    ty: c.ty,
    rep: repOfType(sym.declared),
    t: c.t,
    f: c.f,
    n: c.n,
  };
}

function logicalValue(op: "&&" | "||", a: CondResult, b: CondResult, ty: Type): { e: TExpr; rep: Rep } {
  if (a.rep === "bool" && b.rep === "bool") {
    return { e: op === "&&" ? { k: "and", l: a.e, r: b.e } : { k: "or", l: a.e, r: b.e }, rep: "bool" };
  }
  const decidesA = op === "&&" ? !canBeTruthy(a.ty) : !canBeFalsy(a.ty);
  if (decidesA) return { e: a.e, rep: a.rep };
  const decidesB = op === "&&" ? !canBeFalsy(a.ty) : !canBeTruthy(a.ty);
  if (decidesB) return { e: { k: "seq", first: a.e, then: b.e }, rep: b.rep };
  const wide = repOfType(union(a.ty, ty));
  const v: TExpr = {
    k: "logical",
    op: op,
    l: coerce(a, wide),
    r: coerce(b, wide),
    rep: wide,
    kinds: truthyKinds(a.ty),
  };
  const rep = repOfType(ty);
  return { e: coerce({ e: v, ty: ty, rep: wide }, rep), rep: rep };
}

// expected is the contextual type of e, which `||` passes to its operands as tsc does.
export function checkCond(cx: Cx, e: Expr, env: Env, expected?: Type): CondResult {
  if (e.kind === "Paren") return checkCond(cx, e.expr, env, expected);
  if (e.kind === "Bool") {
    return {
      e: { k: "bool", v: e.value },
      ty: boolLit(e.value),
      rep: "bool",
      t: e.value ? cloneEnv(env) : deadEnv(),
      f: e.value ? deadEnv() : cloneEnv(env),
      n: NO_NARROWING,
    };
  }
  if (e.kind === "Unary" && e.op === "!") {
    const c = checkCond(cx, e.operand, env);
    return {
      e: { k: "not", e: condTest(c) },
      ty: notType(c.ty),
      rep: "bool",
      t: c.f,
      f: c.t,
      n: { k: "not", n: c.n },
    };
  }
  if (e.kind === "Binary" && e.op === "&&") {
    const a = checkCond(cx, e.left, env);
    const b = checkCond(cx, e.right, a.t);
    const ty = canBeTruthy(a.ty) ? union(narrowByTruthiness(a.ty, false), b.ty) : a.ty;
    const v = logicalValue("&&", a, b, ty);
    return {
      e: v.e,
      ty: ty,
      rep: v.rep,
      t: b.t,
      f: joinEnvs([a.f, b.f]),
      n: { k: "and", l: a.n, r: b.n },
    };
  }
  if (e.kind === "Binary" && e.op === "||") {
    const a = checkCond(cx, e.left, env, expected);
    const b = checkCond(cx, e.right, a.f, expected ?? rightContext(e.right, narrowByTruthiness(a.ty, true)));
    const ty = canBeFalsy(a.ty) ? union(narrowByTruthiness(a.ty, true), b.ty) : a.ty;
    const v = logicalValue("||", a, b, ty);
    return {
      e: v.e,
      ty: ty,
      rep: v.rep,
      t: joinEnvs([a.t, b.t]),
      f: b.f,
      n: { k: "or", l: a.n, r: b.n },
    };
  }
  if (e.kind === "Binary" && (e.op === "===" || e.op === "!==")) return checkEquality(cx, e, env);
  if (e.kind === "Binary" && e.op === "??") return checkCoalesceCond(cx, e, env);
  if (e.kind === "InstanceOf") return checkInstanceOf(cx, e, env);
  if (e.kind === "Call" && isArrayIsArray(cx, e)) return checkIsArray(cx, e, env);
  if (
    e.kind === "Assign" && e.op === "=" && e.target.kind === "Ident" && unparen(e.value).kind !== "ArrayLit"
  ) {
    return checkAssignCond(cx, e, env);
  }
  const mark = cx.invalidations;
  const r = expected === undefined ? checkExpr(cx, e, env, false) : checkValue(cx, e, env, expected);
  let t = cloneEnv(env);
  let f = cloneEnv(env);
  let n = NO_NARROWING;
  narrowChainObject(cx, e, env, t, cx.invalidations === mark);
  const ref = narrowRef(cx, e, env);
  if (ref !== undefined) {
    narrowIn(t, ref, { k: "truthy", truthy: true }, true);
    narrowIn(f, ref, { k: "truthy", truthy: false }, true);
    n = refNarrowing(ref, { k: "truthy", truthy: true });
  }
  const alias = e.kind === "Ident" && ref !== undefined && ref.constant ? ref.sym.alias : undefined;
  if (alias !== undefined) {
    const inlined: Narrowing = { k: "alias", n: alias };
    t = applyNarrowing(inlined, t, true, 0);
    f = applyNarrowing(inlined, f, false, 0);
    n = bothNarrowing(n, inlined);
  }
  return { e: r.e, ty: r.ty, rep: r.rep, t: t, f: f, n: n };
}
