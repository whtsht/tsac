// Conditions: equality, typeof comparisons, `&&`, `||`, `!` and `??`, and the narrowings they produce.

import { Expr } from "../ast.ts";
import { baseRep, CmpOp, hasSideEffect, isNullableRep, Rep, repOfType, TExpr, truthyKinds } from "../tir.ts";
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
  Type,
  typeofImplied,
  typeToString,
  UNDEFINED,
  union,
} from "../types.ts";
import { writableVar } from "./access.ts";
import { rejectUnknown } from "./call.ts";
import {
  Checked,
  coerce,
  coerceTo,
  CondResult,
  condTest,
  Cx,
  Env,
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
  refNarrowing,
  setVar,
} from "./env.ts";
import { checkExpr, checkValue } from "./expr.ts";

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
    case "Bool":
    case "Ident":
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
      return assignsTo(e.expr, name);
    case "Cond":
      return assignsTo(e.cond, name) || assignsTo(e.then, name) || assignsTo(e.else, name);
    // Creating an arrow function does not run its body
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

export function condAsValue(cx: Cx, e: Expr, env: Env): Checked {
  const c = condValue(cx, e, env);
  return { e: c.e, ty: c.ty, rep: c.rep };
}

// Checks an expression as a condition and continues with the join of both outcomes
export function condValue(cx: Cx, e: Expr, env: Env): CondResult {
  const c = checkCond(cx, e, env);
  assignEnv(env, joinEnvs([c.t, c.f]));
  return c;
}

// Operand of `typeof x === "name"` or `"name" === typeof x` as tsc recognizes it for narrowing
// (parentheses are allowed around both sides)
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
  // The left operand is read before the right one is evaluated: if that evaluation can change a
  // property, the comparison need not describe the property's value afterwards
  const leftSettled = cx.invalidations === mark;
  const tc = typeofComparison(e);
  if (tc !== undefined) return checkTypeofEquality(cx, e, env, l, r, tc.operand, tc.name);
  rejectUnknown(cx, l.ty, e.left.pos, "comparing");
  rejectUnknown(cx, r.ty, e.right.pos, "comparing");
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
  if (!equalityComparable(l.ty, r.ty)) {
    report(
      cx,
      e.pos,
      "This comparison appears to be unintentional because the types '" + typeToString(l.ty) + "' and '" +
        typeToString(r.ty) + "' have no overlap.",
    );
  }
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
        "(tsc narrows it to a type tsac cannot represent)",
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

// "undef" or "null" when r has no side effect and its type has the single member undefined or null, so
// that its value is that constant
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
    // A pointer and a nullable pointer of the same kind are compared without conversion
    if (baseRep(l.rep) === baseRep(r.rep) && (isNullableRep(l.rep) || isNullableRep(r.rep))) {
      return { k: "cmp", op: op, l: l.e, r: r.e, rep: isNullableRep(l.rep) ? l.rep : r.rep };
    }
    return { k: "cmp", op: op, l: coerce(l, "val"), r: coerce(r, "val"), rep: "val" };
  }
  return op === "===" ? test : { k: "not", e: test };
}

// Error tsc reports for `??` from the syntax of the left operand alone: TS2869 when the left
// operand can never be nullish, TS2871 when it is always nullish (getSyntacticNullishnessSemantics)
function nullishSyntaxError(e: Expr): string | undefined {
  let u = e;
  while (u.kind === "Paren" || u.kind === "As") u = u.expr;
  switch (u.kind) {
    case "Call":
    case "Member":
    case "Index":
      return undefined;
    case "Ident":
      return u.name === "undefined" ? "This expression is always nullish." : undefined;
    case "Null":
      return "This expression is always nullish.";
    case "Binary":
      if (u.op === "??" || u.op === "||" || u.op === "&&") return undefined;
      break;
    case "Assign":
      // The value of an assignment is its right operand
      if (u.op === "=") return nullishSyntaxError(u.value);
      break;
    case "Cond": {
      // The value is one of the branches: an error applies only when it applies to both
      const err = nullishSyntaxError(u.then);
      return err === nullishSyntaxError(u.else) ? err : undefined;
    }
  }
  return "Right operand of ?? is unreachable because the left operand is never nullish.";
}

interface CoalesceParts {
  l: Checked;
  // Environment after the left operand when it is neither undefined nor null
  nonNull: Env;
  // Environment after the left operand when it is undefined or null (the right operand is evaluated in it)
  nullish: Env;
}

// Left operand of `l ?? r`. tsc narrows the left operand to undefined or null while checking the right
// operand, and to its other members on the path that skips the right operand.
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

export function checkCoalesce(
  cx: Cx,
  e: Expr & { kind: "Binary" },
  env: Env,
  expected: Type | undefined,
): Checked {
  const p = coalesceLeft(cx, e, env);
  // As in tsc, the contextual type of the right operand is that of the whole expression or else the
  // type of the left operand
  const ctx = expected === undefined ? removeNullish(p.l.ty) : expected;
  const r = checkValue(cx, e.right, p.nullish, ctx);
  assignEnv(env, joinEnvs([p.nonNull, p.nullish]));
  return coalesceResult(p.l, r);
}

// `cond ? then : else`. As in tsc, each branch is checked with the narrowing of its outcome of the
// condition and with the contextual type of the whole expression, and the type is the union of the
// types of the branches. tsc does not narrow by the branches when the whole expression is a condition
// (narrowType has no case for a conditional expression), so checkCond checks it as a value.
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

// `l ?? r` as a condition: the right operand is checked as a condition, and the path that skips it
// reaches both branches without narrowing. tsc does not inline `??` through aliases.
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

// `x = value` as a condition: the references in the value are narrowed as in a condition, then x is
// narrowed by truthiness (tsc's narrowType for an assignment expression)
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

// The value of `a && b` or `a || b`, whose type is ty: a when a is falsy (for &&) or truthy (for ||),
// otherwise b. With boolean operands it is C's && or ||.
function logicalValue(op: "&&" | "||", a: CondResult, b: CondResult, ty: Type): { e: TExpr; rep: Rep } {
  if (a.rep === "bool" && b.rep === "bool") {
    return { e: op === "&&" ? { k: "and", l: a.e, r: b.e } : { k: "or", l: a.e, r: b.e }, rep: "bool" };
  }
  // When the type of a decides the outcome, the value is that of one operand, whose representation can
  // differ from the other operand's (`5 && "five"`)
  const decidesA = op === "&&" ? !canBeTruthy(a.ty) : !canBeFalsy(a.ty);
  if (decidesA) return { e: a.e, rep: a.rep };
  const decidesB = op === "&&" ? !canBeFalsy(a.ty) : !canBeTruthy(a.ty);
  if (decidesB) return { e: { k: "seq", first: a.e, then: b.e }, rep: b.rep };
  // a is tested in a representation that holds all of its values; the value of the logical
  // expression, of type ty, is then converted to the representation of ty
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

export function checkCond(cx: Cx, e: Expr, env: Env): CondResult {
  if (e.kind === "Paren") return checkCond(cx, e.expr, env);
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
    const a = checkCond(cx, e.left, env);
    const b = checkCond(cx, e.right, a.f);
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
  if (
    e.kind === "Assign" && e.op === "=" && e.target.kind === "Ident" && unparen(e.value).kind !== "ArrayLit"
  ) {
    return checkAssignCond(cx, e, env);
  }
  const r = checkExpr(cx, e, env, false);
  let t = cloneEnv(env);
  let f = cloneEnv(env);
  let n = NO_NARROWING;
  const ref = narrowRef(cx, e, env);
  if (ref !== undefined) {
    narrowIn(t, ref, { k: "truthy", truthy: true }, true);
    narrowIn(f, ref, { k: "truthy", truthy: false }, true);
    n = refNarrowing(ref, { k: "truthy", truthy: true });
  }
  // tsc inlines the condition only through a constant reference (an imported const is not one)
  const alias = e.kind === "Ident" && ref !== undefined && ref.constant ? ref.sym.alias : undefined;
  if (alias !== undefined) {
    const inlined: Narrowing = { k: "alias", n: alias };
    t = applyNarrowing(inlined, t, true, 0);
    f = applyNarrowing(inlined, f, false, 0);
    n = bothNarrowing(n, inlined);
  }
  return { e: r.e, ty: r.ty, rep: r.rep, t: t, f: f, n: n };
}
