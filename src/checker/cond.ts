// Conditions: equality, typeof comparisons, `&&`, `||`, `!` and `??`, and the narrowings they produce.

import { Expr } from "../ast.ts";
import { CmpOp, repOfType, TExpr } from "../tir.ts";
import {
  assignable,
  assignmentReduced,
  BOOLEAN,
  boolLit,
  canBeFalsy,
  canBeTruthy,
  equalityComparable,
  falsyPart,
  hasMember,
  narrowByTruthiness,
  Narrowing,
  removeUndefined,
  truthyPart,
  Type,
  typeofImplied,
  typeToString,
  UNDEFINED,
  union,
} from "../types.ts";
import { checkIndex, checkMember, ReadUse, writableVar } from "./access.ts";
import { rejectUnknown } from "./call.ts";
import {
  Checked,
  coerce,
  coerceTo,
  CondResult,
  Cx,
  Env,
  NEVER,
  NO_NARROWING,
  report,
  requireBoolean,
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
  soundType,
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

// An operand of ===, !== or typeof: these use only the run-time tag and payload of a tagged value,
// so any element or property may be read for them
export function checkCompared(cx: Cx, e: Expr, env: Env): Checked {
  const u = unparen(e);
  if (u.kind === "Index") return checkIndex(cx, u, env, "tag");
  if (u.kind === "Member") return checkMember(cx, u, env, "tag");
  return checkExpr(cx, e, env, false);
}

// A type that contains the value of an operand of `===`, which is read for its tag only
// (checkCompared): the sound type of a reference (see soundNarrow)
function operandSound(cx: Cx, e: Expr, env: Env, r: Checked): Type {
  const ref = narrowRef(cx, e, env);
  return ref === undefined ? r.ty : soundType(env, ref);
}

function checkEquality(cx: Cx, e: Expr & { kind: "Binary" }, env: Env): CondResult {
  const l = checkCompared(cx, e.left, env);
  const leftSoundType = operandSound(cx, e.left, env, l);
  const mark = cx.invalidations;
  const r = checkCompared(cx, e.right, env);
  const rightSoundType = operandSound(cx, e.right, env, r);
  // The left operand is read before the right one is evaluated: if that evaluation can change a
  // property, the comparison need not describe the property's value afterwards
  const leftSound = cx.invalidations === mark;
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
  } else if (hasMember(l.ty, "arr") && hasMember(r.ty, "arr")) {
    report(cx, e.pos, "comparing arrays is not supported");
  } else if (hasMember(l.ty, "map") && hasMember(r.ty, "map")) {
    report(cx, e.pos, "comparing Maps is not supported");
  }
  const isEq = e.op === "===";
  const t = cloneEnv(env);
  const f = cloneEnv(env);
  let n = NO_NARROWING;
  const lr = narrowRef(cx, e.left, env);
  if (lr !== undefined && !assignsTo(e.right, lr.sym.name)) {
    const sound = rightSoundType;
    narrowIn(t, lr, { k: "eq", value: r.ty, isEq: isEq, sound: sound }, leftSound);
    narrowIn(f, lr, { k: "eq", value: r.ty, isEq: !isEq, sound: sound }, leftSound);
    n = refNarrowing(lr, { k: "eq", value: r.ty, isEq: isEq, sound: sound });
  }
  const rr = narrowRef(cx, e.right, env);
  if (rr !== undefined) {
    const sound = leftSoundType;
    narrowIn(t, rr, { k: "eq", value: l.ty, isEq: isEq, sound: sound }, true);
    narrowIn(f, rr, { k: "eq", value: l.ty, isEq: !isEq, sound: sound }, true);
    n = bothNarrowing(n, refNarrowing(rr, { k: "eq", value: l.ty, isEq: isEq, sound: sound }));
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
  } else if (ref !== undefined) {
    narrowIn(t, ref, { k: "typeof", name: name, isEq: isEq }, true);
    narrowIn(f, ref, { k: "typeof", name: name, isEq: !isEq }, true);
    n = refNarrowing(ref, { k: "typeof", name: name, isEq: isEq });
  }
  // The typeof expression is the left or the right operand; the other one is the string literal
  const target = l.e.k === "typeof" ? l.e.e : r.e.k === "typeof" ? r.e.e : l.e;
  const test: TExpr = { k: "typeis", e: target, name: name };
  return { e: isEq ? test : { k: "not", e: test }, ty: BOOLEAN, rep: "bool", t: t, f: f, n: n };
}

export function equalityExpr(op: CmpOp, l: Checked, r: Checked): TExpr {
  if (r.e.k !== "undef" && l.e.k !== "undef") {
    if (l.rep === r.rep) return { k: "cmp", op: op, l: l.e, r: r.e, rep: l.rep };
    return { k: "cmp", op: op, l: coerce(l, "val"), r: coerce(r, "val"), rep: "val" };
  }
  const test: TExpr = { k: "isundef", e: r.e.k === "undef" ? l.e : r.e };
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
  // Environment after the left operand when it is not undefined
  nonNull: Env;
  // Environment after the left operand when it is undefined (the right operand is evaluated in it)
  nullish: Env;
}

// Left operand of `l ?? r`. tsc narrows the left operand to undefined while checking the right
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
    narrowIn(nonNull, ref, { k: "eq", value: UNDEFINED, isEq: false, sound: UNDEFINED }, true);
    narrowIn(nullish, ref, { k: "eq", value: UNDEFINED, isEq: true, sound: UNDEFINED }, true);
  }
  return { l: l, nonNull: nonNull, nullish: nullish };
}

function coalesceResult(l: Checked, r: Checked): Checked {
  if (!hasMember(l.ty, "undef")) return l;
  const ty = union(removeUndefined(l.ty), r.ty);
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
  const ctx = expected === undefined ? removeUndefined(p.l.ty) : expected;
  const r = checkValue(cx, e.right, p.nullish, ctx);
  assignEnv(env, joinEnvs([p.nonNull, p.nullish]));
  return coalesceResult(p.l, r);
}

// `cond ? then : else`. As in tsc, each branch is checked with the narrowing of its outcome of the
// condition and with the contextual type of the whole expression, and the type is the union of the
// types of the branches. tsc does not narrow by the branches when the whole expression is a condition
// (narrowType has no case for a conditional expression), so checkCondFor checks it as a value.
export function checkConditional(
  cx: Cx,
  e: Expr & { kind: "Cond" },
  env: Env,
  expected: Type | undefined,
): Checked {
  const c = checkBranch(cx, e.cond, env);
  requireBoolean(cx, c.ty, e.cond.pos);
  const a = checkValue(cx, e.then, c.t, expected);
  const b = checkValue(cx, e.else, c.f, expected);
  assignEnv(env, joinEnvs([c.t, c.f]));
  const ty = union(a.ty, b.ty);
  const rep = repOfType(ty);
  return {
    e: { k: "cond", cond: c.e, then: coerce(a, rep), els: coerce(b, rep), rep: rep },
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

export function checkCond(cx: Cx, e: Expr, env: Env): CondResult {
  return checkCondFor(cx, e, env, "value");
}

// The condition of an if statement, a loop or a conditional expression: its value only selects a branch
export function checkBranch(cx: Cx, e: Expr, env: Env): CondResult {
  return checkCondFor(cx, e, env, "branch");
}

// use is "branch" when the value of e only selects a branch. The operands of `!`, `&&` and `||` then
// do too: the value of `a && b` is the value of a or of b.
function checkCondFor(cx: Cx, e: Expr, env: Env, use: ReadUse): CondResult {
  if (e.kind === "Paren") return checkCondFor(cx, e.expr, env, use);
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
    const c = checkCondFor(cx, e.operand, env, use);
    requireBoolean(cx, c.ty, e.operand.pos);
    return {
      e: { k: "not", e: c.e },
      ty: notType(c.ty),
      rep: "bool",
      t: c.f,
      f: c.t,
      n: { k: "not", n: c.n },
    };
  }
  if (e.kind === "Binary" && e.op === "&&") {
    const a = checkCondFor(cx, e.left, env, use);
    requireBoolean(cx, a.ty, e.left.pos);
    const b = checkCondFor(cx, e.right, a.t, use);
    requireBoolean(cx, b.ty, e.right.pos);
    const ty = canBeTruthy(a.ty) ? union(falsyPart(a.ty), b.ty) : a.ty;
    return {
      e: { k: "and", l: a.e, r: b.e },
      ty: ty,
      rep: "bool",
      t: b.t,
      f: joinEnvs([a.f, b.f]),
      n: { k: "and", l: a.n, r: b.n },
    };
  }
  if (e.kind === "Binary" && e.op === "||") {
    const a = checkCondFor(cx, e.left, env, use);
    requireBoolean(cx, a.ty, e.left.pos);
    const b = checkCondFor(cx, e.right, a.f, use);
    requireBoolean(cx, b.ty, e.right.pos);
    const ty = canBeFalsy(a.ty) ? union(truthyPart(a.ty), b.ty) : a.ty;
    return {
      e: { k: "or", l: a.e, r: b.e },
      ty: ty,
      rep: "bool",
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
  const u = unparen(e);
  const r = use === "branch" && u.kind === "Member"
    ? checkMember(cx, u, env, use)
    : checkExpr(cx, e, env, false);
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
  const alias = u.kind === "Ident" && ref !== undefined && ref.constant ? ref.sym.alias : undefined;
  if (alias !== undefined) {
    const inlined: Narrowing = { k: "alias", n: alias };
    t = applyNarrowing(inlined, t, true, 0);
    f = applyNarrowing(inlined, f, false, 0);
    n = bothNarrowing(n, inlined);
  }
  return { e: r.e, ty: r.ty, rep: r.rep, t: t, f: f, n: n };
}
