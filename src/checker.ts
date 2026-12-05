// Type checker. Resolves names, checks types and produces the typed IR.
//
// Narrowing is flow-sensitive, as in tsc: an environment maps each variable to its narrowed type at
// the current program point. Conditions produce one environment for the true branch and one for the
// false branch; branches are joined by union; loops are iterated until the loop-head environment
// stops changing. tsac tracks literal types so that it rejects comparisons tsc rejects (TS2367).
// Iterations used to compute a loop fixed point run in "dry" mode: their diagnostics are discarded
// and only the final pass reports errors and produces IR.
//
// Besides variables, tsc narrows property references such as `a.length`. An assignment to `a`
// discards that narrowing, but a call such as `a.push(1)` does not, although it changes the length.
// tsac reproduces this so that it rejects the comparisons tsc rejects. A narrowed `length` type can
// therefore be wrong about the run-time value; such types only affect which programs are rejected,
// never the generated code.

import { Expr, FuncDecl, Stmt, TypeNode, VarDecl } from "./ast.ts";
import { Diag } from "./diag.ts";
import { FuncSym, Rep, repOfType, TExpr, TFunc, TProgram, TStmt, VarSym } from "./tir.ts";
import {
  arrayElem,
  arrayOf,
  assignable,
  assignmentReduced,
  BOOLEAN,
  boolLit,
  canBeFalsy,
  canBeTruthy,
  equalityComparable,
  falsyPart,
  isBooleanType,
  isNumberType,
  isStringType,
  narrowByEquality,
  narrowByTruthiness,
  NUMBER,
  numLit,
  STRING,
  strLit,
  truthyPart,
  Type,
  typeEquals,
  typeToString,
  union,
  widen,
} from "./types.ts";

type Binding = { k: "var"; sym: VarSym } | { k: "func"; fn: FuncSym };

interface Scope {
  names: Map<string, Binding>;
  parent: Scope | undefined;
}

interface Env {
  // True when the program point is unreachable
  dead: boolean;
  // Narrowed types of references, keyed by varKey or lengthKey; a missing entry means the declared type
  vars: Map<string, Type>;
}

interface LoopCtx {
  breaks: Env[];
  conts: Env[];
}

interface Cx {
  diags: Diag[];
  dry: number;
  scope: Scope;
  loops: LoopCtx[];
  inFunc: boolean;
  // Return type of the current function; undefined means void
  ret: Type | undefined;
  nextId: number;
}

interface Checked {
  e: TExpr;
  ty: Type;
  rep: Rep;
}

interface CondResult {
  e: TExpr;
  ty: Type;
  t: Env;
  f: Env;
}

const NEVER: Type = [];

function report(cx: Cx, pos: number, message: string): void {
  if (cx.dry === 0) cx.diags.push({ pos: pos, message: message });
}

// ---- Environments ----

function newEnv(): Env {
  return { dead: false, vars: new Map() };
}

function deadEnv(): Env {
  return { dead: true, vars: new Map() };
}

function cloneEnv(e: Env): Env {
  return { dead: e.dead, vars: new Map(e.vars) };
}

function joinEnvs(envs: Env[]): Env {
  const live: Env[] = [];
  for (const e of envs) {
    if (!e.dead) live.push(e);
  }
  const first = live[0];
  if (first === undefined) return deadEnv();
  const out = newEnv();
  for (const [id, t] of first.vars) {
    let acc = t;
    let inAll = true;
    for (const other of live) {
      const o = other.vars.get(id);
      if (o === undefined) inAll = false;
      else acc = union(acc, o);
    }
    if (inAll) out.vars.set(id, acc);
  }
  return out;
}

function envEquals(a: Env, b: Env): boolean {
  if (a.dead !== b.dead) return false;
  if (a.vars.size !== b.vars.size) return false;
  for (const [id, t] of a.vars) {
    const o = b.vars.get(id);
    if (o === undefined || !typeEquals(t, o)) return false;
  }
  return true;
}

function varKey(sym: VarSym): string {
  return "" + sym.id;
}

// Key of the reference `x.length` for a string or array variable x
function lengthKey(sym: VarSym): string {
  return sym.id + ".length";
}

function typeOfKey(env: Env, key: string, declared: Type): Type {
  if (env.dead) return declared;
  const t = env.vars.get(key);
  if (t !== undefined) return t;
  return declared;
}

function typeOfVar(env: Env, sym: VarSym): Type {
  return typeOfKey(env, varKey(sym), sym.declared);
}

// Records the type of a variable after an assignment or declaration. A new value also discards the
// narrowing of `x.length`.
function setVar(env: Env, sym: VarSym, t: Type): void {
  if (env.dead) return;
  env.vars.set(varKey(sym), t);
  env.vars.delete(lengthKey(sym));
}

// ---- Names ----

function lookup(cx: Cx, name: string): Binding | undefined {
  let s: Scope | undefined = cx.scope;
  while (s !== undefined) {
    const b = s.names.get(name);
    if (b !== undefined) return b;
    s = s.parent;
  }
  return undefined;
}

function newVarSym(cx: Cx, name: string, isConst: boolean, isTopLevel: boolean): VarSym {
  const id = cx.nextId;
  cx.nextId += 1;
  return {
    id: id,
    name: name,
    declared: NEVER,
    isConst: isConst,
    isTopLevel: isTopLevel,
    ready: false,
    cname: "v_" + name + "_" + id,
  };
}

// Block-scoped declarations are visible in the whole block, so they are registered before the
// statements are checked. A reference that reaches a declaration before it is checked is a use
// before declaration (which tsc reports and which would throw a ReferenceError at run time).
function predeclare(cx: Cx, scope: Scope, stmts: Stmt[], isTopLevel: boolean): void {
  for (const s of stmts) {
    if (s.kind !== "VarDecl") continue;
    if (scope.names.has(s.name)) {
      report(cx, s.pos, "Cannot redeclare block-scoped variable '" + s.name + "'.");
      continue;
    }
    scope.names.set(s.name, { k: "var", sym: newVarSym(cx, s.name, s.decl === "const", isTopLevel) });
  }
}

function resolveType(cx: Cx, t: TypeNode): Type {
  if (t.kind === "TArray") return arrayOf(resolveType(cx, t.elem));
  if (t.kind === "TPrim") {
    if (t.name === "number") return NUMBER;
    if (t.name === "boolean") return BOOLEAN;
    if (t.name === "string") return STRING;
    if (t.name === "void") {
      report(cx, t.pos, "'void' is only allowed as a return type");
      return NUMBER;
    }
    report(cx, t.pos, "type '" + t.name + "' is not supported yet");
    return NUMBER;
  }
  report(cx, t.pos, "union types are not supported yet");
  return NUMBER;
}

// ---- Expressions ----

function errorResult(): Checked {
  return { e: { k: "num", v: 0 }, ty: NEVER, rep: "f64" };
}

function unparen(e: Expr): Expr {
  let cur = e;
  while (cur.kind === "Paren") cur = cur.expr;
  return cur;
}

// The variable a reference expression denotes, if it can be narrowed.
function refSym(cx: Cx, e: Expr): VarSym | undefined {
  const u = unparen(e);
  if (u.kind !== "Ident") return undefined;
  const b = lookup(cx, u.name);
  if (b === undefined || b.k !== "var" || !b.sym.ready) return undefined;
  return b.sym;
}

// A reference that tsc narrows: a variable, or `x.length` for a string or array variable x.
interface Ref {
  key: string;
  sym: VarSym;
  declared: Type;
}

function narrowRef(cx: Cx, e: Expr): Ref | undefined {
  const u = unparen(e);
  if (u.kind === "Member" && u.name === "length") {
    const sym = refSym(cx, u.object);
    if (sym === undefined) return undefined;
    const rep = repOfType(sym.declared);
    if (rep !== "str" && rep !== "arr") return undefined;
    return { key: lengthKey(sym), sym: sym, declared: NUMBER };
  }
  const sym = refSym(cx, u);
  if (sym === undefined) return undefined;
  return { key: varKey(sym), sym: sym, declared: sym.declared };
}

// Whether the expression assigns to a variable with the given name.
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
      return e.elems.some((x) => assignsTo(x, name));
    case "Unary":
      return assignsTo(e.operand, name);
    case "Update":
      return (e.target.kind === "Ident" && e.target.name === name) || assignsTo(e.target, name);
    case "Binary":
      return assignsTo(e.left, name) || assignsTo(e.right, name);
    case "Assign":
      return (e.target.kind === "Ident" && e.target.name === name) || assignsTo(e.value, name);
    case "Call":
      return assignsTo(e.callee, name) || e.args.some((x) => assignsTo(x, name));
    case "Member":
      return assignsTo(e.object, name);
    case "Index":
      return assignsTo(e.object, name) || assignsTo(e.index, name);
    case "As":
      return assignsTo(e.expr, name);
  }
}

function requireNumber(cx: Cx, r: Checked, pos: number): void {
  if (!isNumberType(r.ty)) {
    report(
      cx,
      pos,
      "An arithmetic operand must be of type 'number' (got '" + typeToString(r.ty) + "').",
    );
  }
}

function requireBoolean(cx: Cx, ty: Type, pos: number): void {
  if (!isBooleanType(ty)) {
    report(
      cx,
      pos,
      "a condition must be of type 'boolean' (got '" + typeToString(ty) +
        "'); tsac does not convert other types to boolean",
    );
  }
}

function notType(t: Type): Type {
  const truthy = canBeTruthy(t);
  const falsy = canBeFalsy(t);
  if (truthy && !falsy) return boolLit(false);
  if (falsy && !truthy) return boolLit(true);
  return BOOLEAN;
}

// Resolves an assignment target to a writable variable.
function writableVar(cx: Cx, target: Expr): VarSym | undefined {
  if (target.kind !== "Ident") {
    report(cx, target.pos, "assignment to properties or elements is not supported");
    return undefined;
  }
  const b = lookup(cx, target.name);
  if (b === undefined) {
    report(cx, target.pos, "Cannot find name '" + target.name + "'.");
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
  if (sym.isTopLevel && cx.inFunc) {
    report(cx, target.pos, "referencing top-level variables from functions is not supported yet");
    return undefined;
  }
  if (sym.isConst) {
    report(cx, target.pos, "Cannot assign to '" + target.name + "' because it is a constant.");
    return undefined;
  }
  return sym;
}

function checkIdent(cx: Cx, name: string, pos: number, env: Env): Checked {
  const b = lookup(cx, name);
  if (b === undefined) {
    if (name === "undefined" || name === "NaN" || name === "Infinity") {
      report(cx, pos, "'" + name + "' is not supported yet");
    } else if (name === "console" || name === "Math") {
      report(cx, pos, "'" + name + "' can only be used to call its supported methods");
    } else {
      report(cx, pos, "Cannot find name '" + name + "'.");
    }
    return errorResult();
  }
  if (b.k === "func") {
    report(cx, pos, "functions cannot be used as values (not supported)");
    return errorResult();
  }
  const sym = b.sym;
  if (!sym.ready) {
    report(cx, pos, "Block-scoped variable '" + name + "' used before its declaration.");
    return errorResult();
  }
  if (sym.isTopLevel && cx.inFunc) {
    report(cx, pos, "referencing top-level variables from functions is not supported yet");
    return errorResult();
  }
  return { e: { k: "var", sym: sym }, ty: typeOfVar(env, sym), rep: repOfType(sym.declared) };
}

function isBuiltinObject(cx: Cx, e: Expr, name: string): boolean {
  return e.kind === "Ident" && e.name === name && lookup(cx, name) === undefined;
}

function checkCall(cx: Cx, e: Expr & { kind: "Call" }, env: Env): Checked {
  const callee = e.callee;
  if (callee.kind === "Member" && isBuiltinObject(cx, callee.object, "console") && callee.name === "log") {
    const args: TExpr[] = [];
    let i = 0;
    for (const a of e.args) {
      const r = checkExpr(cx, a, env, false);
      if (!isNumberType(r.ty) && !isBooleanType(r.ty) && !isStringType(r.ty)) {
        report(
          cx,
          a.pos,
          "console.log arguments must be of a primitive type (got '" + typeToString(r.ty) + "')",
        );
      }
      if (i === 0 && e.args.length > 1 && r.rep === "str" && !isFormatFree(r.ty)) {
        report(
          cx,
          a.pos,
          "when console.log has several arguments, a string first argument must be a literal without '%' " +
            "(console.log would interpret '%' as a format specifier)",
        );
      }
      args.push(r.e);
      i += 1;
    }
    return { e: { k: "log", args: args }, ty: NEVER, rep: "void" };
  }
  if (
    callee.kind === "Member" && isBuiltinObject(cx, callee.object, "Math") &&
    (callee.name === "floor" || callee.name === "sqrt")
  ) {
    if (e.args.length !== 1) {
      report(cx, e.pos, "Expected 1 arguments, but got " + e.args.length + ".");
      return errorResult();
    }
    const a = e.args[0];
    if (a === undefined) return errorResult();
    const r = checkExpr(cx, a, env, false);
    requireNumber(cx, r, a.pos);
    return { e: { k: "math", fn: callee.name, arg: r.e }, ty: NUMBER, rep: "f64" };
  }
  if (callee.kind === "Member") return checkMethodCall(cx, e, callee, env);
  if (callee.kind !== "Ident") {
    report(
      cx,
      callee.pos,
      "only calls to top-level functions, supported methods, console.log, Math.floor and Math.sqrt are supported",
    );
    return errorResult();
  }
  const b = lookup(cx, callee.name);
  if (b === undefined) {
    report(cx, callee.pos, "Cannot find name '" + callee.name + "'.");
    return errorResult();
  }
  if (b.k !== "func") {
    report(cx, callee.pos, "This expression is not callable.");
    return errorResult();
  }
  const fn = b.fn;
  if (e.args.length !== fn.params.length) {
    report(cx, e.pos, "Expected " + fn.params.length + " arguments, but got " + e.args.length + ".");
    return errorResult();
  }
  const args: TExpr[] = [];
  let i = 0;
  for (const a of e.args) {
    const p = fn.params[i];
    const r = checkValue(cx, a, env, p === undefined ? undefined : p.declared);
    if (p !== undefined && !assignable(r.ty, p.declared)) {
      report(
        cx,
        a.pos,
        "Argument of type '" + typeToString(r.ty) + "' is not assignable to parameter of type '" +
          typeToString(p.declared) + "'.",
      );
    }
    args.push(r.e);
    i += 1;
  }
  return {
    e: { k: "call", fn: fn, args: args },
    ty: fn.ret === undefined ? NEVER : fn.ret,
    rep: repOfType(fn.ret),
  };
}

// Whether console.log leaves a first argument of this type unchanged when other arguments follow:
// every value is a string literal without '%'.
function isFormatFree(t: Type): boolean {
  for (const m of t) {
    if (m.k !== "str" || m.lit === undefined || m.lit.includes("%")) return false;
  }
  return true;
}

function checkMethodCall(
  cx: Cx,
  e: Expr & { kind: "Call" },
  callee: Expr & { kind: "Member" },
  env: Env,
): Checked {
  const obj = checkExpr(cx, callee.object, env, false);
  if (obj.rep === "str" && callee.name === "charCodeAt") {
    if (e.args.length !== 1) {
      report(cx, e.pos, "Expected 1 arguments, but got " + e.args.length + ".");
      return errorResult();
    }
    const a = e.args[0];
    if (a === undefined) return errorResult();
    const r = checkExpr(cx, a, env, false);
    if (!isNumberType(r.ty)) {
      report(
        cx,
        a.pos,
        "Argument of type '" + typeToString(r.ty) + "' is not assignable to parameter of type 'number'.",
      );
    }
    return { e: { k: "charcode", s: obj.e, index: r.e }, ty: NUMBER, rep: "f64" };
  }
  const elem = arrayElem(obj.ty);
  if (elem !== undefined && callee.name === "push") {
    if (e.args.length !== 1) {
      report(cx, e.pos, "push is only supported with exactly one argument (got " + e.args.length + ")");
      return errorResult();
    }
    const a = e.args[0];
    if (a === undefined) return errorResult();
    const r = checkValue(cx, a, env, elem);
    if (!assignable(r.ty, elem)) {
      report(
        cx,
        a.pos,
        "Argument of type '" + typeToString(r.ty) + "' is not assignable to parameter of type '" +
          typeToString(elem) + "'.",
      );
    }
    // The narrowing of `x.length` is kept, as in tsc
    return { e: { k: "push", elem: repOfType(elem), arr: obj.e, value: r.e }, ty: NUMBER, rep: "f64" };
  }
  report(
    cx,
    callee.pos,
    "method '" + callee.name + "' is not supported on type '" + typeToString(widen(obj.ty)) + "'",
  );
  return errorResult();
}

function toStr(cx: Cx, r: Checked, pos: number): TExpr {
  if (r.rep === "str") return r.e;
  if (r.rep === "arr") report(cx, pos, "converting an array to a string is not supported");
  return { k: "tostr", e: r.e };
}

// Whether the type can be the element type of an array: number, boolean, string or an array type.
function isElementType(t: Type): boolean {
  if (t.length === 0) return false;
  return isNumberType(t) || isBooleanType(t) || isStringType(t) || arrayElem(t) !== undefined;
}

// Checks an expression whose value goes to a location of type `expected` (a declaration with a type
// annotation, an assignment, an argument or a return value). An array literal takes its element
// type from the expected type, as tsc's contextual typing does.
function checkValue(cx: Cx, e: Expr, env: Env, expected: Type | undefined): Checked {
  const u = unparen(e);
  if (u.kind === "ArrayLit") return checkArrayLit(cx, u, env, expected);
  return checkExpr(cx, e, env, false);
}

function checkArrayLit(
  cx: Cx,
  e: Expr & { kind: "ArrayLit" },
  env: Env,
  expected: Type | undefined,
): Checked {
  const ctxElem = expected === undefined ? undefined : arrayElem(expected);
  const elems: TExpr[] = [];
  let acc: Type = NEVER;
  for (const x of e.elems) {
    const r = checkValue(cx, x, env, ctxElem);
    if (ctxElem !== undefined && !assignable(r.ty, ctxElem)) {
      report(
        cx,
        x.pos,
        "Type '" + typeToString(r.ty) + "' is not assignable to type '" + typeToString(ctxElem) + "'.",
      );
    }
    acc = union(acc, r.ty);
    elems.push(r.e);
  }
  let elem: Type;
  if (ctxElem !== undefined) {
    elem = ctxElem;
  } else if (e.elems.length === 0) {
    report(
      cx,
      e.pos,
      "an empty array literal needs an expected type, such as a type annotation " +
        "(without one, tsc infers an evolving 'any[]' or 'never[]')",
    );
    return errorResult();
  } else {
    // All elements failed to check; their errors are already reported
    if (acc.length === 0) return errorResult();
    // As in tsc, the element type of an array literal is the widened union of the element types
    elem = widen(acc);
    if (!isElementType(elem)) {
      report(
        cx,
        e.pos,
        "array elements must all have the same type (got '" + typeToString(elem) +
          "'); union types are not supported yet",
      );
      return errorResult();
    }
  }
  return { e: { k: "arrlit", elem: repOfType(elem), elems: elems }, ty: arrayOf(elem), rep: "arr" };
}

function operatorError(cx: Cx, pos: number, op: string, l: Type, r: Type): void {
  report(
    cx,
    pos,
    "Operator '" + op + "' cannot be applied to types '" + typeToString(widen(l)) + "' and '" +
      typeToString(widen(r)) + "'.",
  );
}

function checkExpr(cx: Cx, e: Expr, env: Env, allowVoid: boolean): Checked {
  const r = checkExprInner(cx, e, env);
  if (r.rep === "void" && !allowVoid) {
    report(cx, e.pos, "the result of a void call cannot be used as a value");
    return errorResult();
  }
  return r;
}

function checkExprInner(cx: Cx, e: Expr, env: Env): Checked {
  switch (e.kind) {
    case "Num":
      return { e: { k: "num", v: e.value }, ty: numLit(e.value), rep: "f64" };
    case "Bool":
      return { e: { k: "bool", v: e.value }, ty: boolLit(e.value), rep: "bool" };
    case "Str":
      return { e: { k: "str", v: e.value }, ty: strLit(e.value), rep: "str" };
    case "Ident":
      return checkIdent(cx, e.name, e.pos, env);
    case "Paren":
      return checkExpr(cx, e.expr, env, false);
    case "ArrayLit":
      return checkArrayLit(cx, e, env, undefined);
    case "Unary": {
      if (e.op === "!") return condAsValue(cx, e, env);
      if (e.op === "typeof") {
        report(cx, e.pos, "typeof is not supported yet");
        return errorResult();
      }
      const r = checkExpr(cx, e.operand, env, false);
      if (e.op === "+") {
        if (!isNumberType(r.ty)) report(cx, e.pos, "unary '+' is only supported on numbers");
        return { e: r.e, ty: NUMBER, rep: "f64" };
      }
      requireNumber(cx, r, e.pos);
      const operand = unparen(e.operand);
      const ty = operand.kind === "Num" ? numLit(-operand.value) : NUMBER;
      return { e: { k: "neg", e: r.e }, ty: ty, rep: "f64" };
    }
    case "Update": {
      const sym = writableVar(cx, e.target);
      if (sym === undefined) return errorResult();
      if (!isNumberType(typeOfVar(env, sym))) {
        report(cx, e.pos, "An arithmetic operand must be of type 'number'.");
      }
      setVar(env, sym, assignmentReduced(sym.declared, NUMBER));
      return { e: { k: "update", sym: sym, op: e.op, prefix: e.prefix }, ty: NUMBER, rep: "f64" };
    }
    case "Binary": {
      const op = e.op;
      if (op === "&&" || op === "||" || op === "===" || op === "!==") return condAsValue(cx, e, env);
      if (op === "??") {
        report(cx, e.pos, "'??' is not supported yet");
        return errorResult();
      }
      const l = checkExpr(cx, e.left, env, false);
      const r = checkExpr(cx, e.right, env, false);
      if (op === "<" || op === "<=" || op === ">" || op === ">=") {
        // Both operands are numbers, or both are strings (compared by UTF-16 code units)
        const bothStr = l.rep === "str" && r.rep === "str";
        if (l.rep === "arr" || r.rep === "arr") {
          report(cx, e.pos, "relational comparison of arrays is not supported");
        } else if (!bothStr && (!isNumberType(l.ty) || !isNumberType(r.ty))) {
          operatorError(cx, e.pos, op, l.ty, r.ty);
        }
        const rep = bothStr ? "str" : "f64";
        return { e: { k: "cmp", op: op, l: l.e, r: r.e, rep: rep }, ty: BOOLEAN, rep: "bool" };
      }
      if (op === "+" && (l.rep === "str" || r.rep === "str")) {
        // A string on either side makes `+` a concatenation; the other operand is converted with ToString
        return {
          e: { k: "concat", l: toStr(cx, l, e.left.pos), r: toStr(cx, r, e.right.pos) },
          ty: STRING,
          rep: "str",
        };
      }
      if (!isNumberType(l.ty) || !isNumberType(r.ty)) operatorError(cx, e.pos, op, l.ty, r.ty);
      return { e: { k: "arith", op: op, l: l.e, r: r.e }, ty: NUMBER, rep: "f64" };
    }
    case "Assign": {
      const sym = writableVar(cx, e.target);
      if (sym === undefined) {
        checkExpr(cx, e.value, env, false);
        return errorResult();
      }
      if (e.op === "=") {
        const v = checkValue(cx, e.value, env, sym.declared);
        if (!assignable(v.ty, sym.declared)) {
          report(
            cx,
            e.value.pos,
            "Type '" + typeToString(v.ty) + "' is not assignable to type '" + typeToString(sym.declared) +
              "'.",
          );
        }
        setVar(env, sym, assignmentReduced(sym.declared, v.ty));
        return { e: { k: "assign", sym: sym, value: v.e }, ty: v.ty, rep: repOfType(sym.declared) };
      }
      if (e.op === "+=" && repOfType(sym.declared) === "str") {
        const v = checkExpr(cx, e.value, env, false);
        setVar(env, sym, assignmentReduced(sym.declared, STRING));
        return { e: { k: "append", sym: sym, value: toStr(cx, v, e.value.pos) }, ty: STRING, rep: "str" };
      }
      if (!isNumberType(typeOfVar(env, sym))) {
        report(
          cx,
          e.pos,
          "Operator '" + e.op + "' cannot be applied to type '" + typeToString(sym.declared) + "'.",
        );
      }
      const v = checkExpr(cx, e.value, env, false);
      requireNumber(cx, v, e.value.pos);
      setVar(env, sym, assignmentReduced(sym.declared, NUMBER));
      const aop = e.op === "+=" ? "+" : e.op === "-=" ? "-" : e.op === "*=" ? "*" : e.op === "/=" ? "/" : "%";
      return { e: { k: "compound", sym: sym, op: aop, value: v.e }, ty: NUMBER, rep: "f64" };
    }
    case "Call":
      return checkCall(cx, e, env);
    case "Member": {
      const obj = checkExpr(cx, e.object, env, false);
      if ((obj.rep === "str" || obj.rep === "arr") && e.name === "length") {
        const ref = narrowRef(cx, e);
        const ty = ref === undefined ? NUMBER : typeOfKey(env, ref.key, ref.declared);
        const node: TExpr = obj.rep === "str" ? { k: "strlen", e: obj.e } : { k: "arrlen", e: obj.e };
        return { e: node, ty: ty, rep: "f64" };
      }
      report(
        cx,
        e.pos,
        "property '" + e.name + "' is not supported on type '" + typeToString(widen(obj.ty)) + "'",
      );
      return errorResult();
    }
    case "Index":
      report(cx, e.pos, "element access is not supported yet");
      return errorResult();
    case "As":
      report(cx, e.pos, "'as' is not supported yet");
      return errorResult();
  }
}

// Boolean operators in a value position: check as a condition, then join both outcomes.
function condAsValue(cx: Cx, e: Expr, env: Env): Checked {
  const c = checkCond(cx, e, env);
  const joined = joinEnvs([c.t, c.f]);
  env.dead = joined.dead || env.dead;
  env.vars = joined.vars;
  return { e: c.e, ty: c.ty, rep: "bool" };
}

function checkEquality(cx: Cx, e: Expr & { kind: "Binary" }, env: Env): CondResult {
  const l = checkExpr(cx, e.left, env, false);
  const r = checkExpr(cx, e.right, env, false);
  if (!equalityComparable(l.ty, r.ty)) {
    report(
      cx,
      e.pos,
      "This comparison appears to be unintentional because the types '" + typeToString(l.ty) + "' and '" +
        typeToString(r.ty) + "' have no overlap.",
    );
  } else if (l.rep !== r.rep) {
    report(cx, e.pos, "comparing values of different types is not supported");
  } else if (l.rep === "arr") {
    report(cx, e.pos, "comparing arrays is not supported");
  }
  const isEq = e.op === "===";
  const t = cloneEnv(env);
  const f = cloneEnv(env);
  const lr = narrowRef(cx, e.left);
  if (lr !== undefined && !assignsTo(e.right, lr.sym.name)) {
    const cur = typeOfKey(env, lr.key, lr.declared);
    t.vars.set(lr.key, narrowByEquality(cur, r.ty, isEq));
    f.vars.set(lr.key, narrowByEquality(cur, r.ty, !isEq));
  }
  const rr = narrowRef(cx, e.right);
  if (rr !== undefined) {
    const cur = typeOfKey(env, rr.key, rr.declared);
    t.vars.set(rr.key, narrowByEquality(cur, l.ty, isEq));
    f.vars.set(rr.key, narrowByEquality(cur, l.ty, !isEq));
  }
  const op = isEq ? "===" : "!==";
  return { e: { k: "cmp", op: op, l: l.e, r: r.e, rep: l.rep }, ty: BOOLEAN, t: t, f: f };
}

// Checks a boolean expression and returns the environments in which it is true and false.
function checkCond(cx: Cx, e: Expr, env: Env): CondResult {
  if (e.kind === "Paren") return checkCond(cx, e.expr, env);
  if (e.kind === "Bool") {
    return {
      e: { k: "bool", v: e.value },
      ty: boolLit(e.value),
      t: e.value ? cloneEnv(env) : deadEnv(),
      f: e.value ? deadEnv() : cloneEnv(env),
    };
  }
  if (e.kind === "Unary" && e.op === "!") {
    const c = checkCond(cx, e.operand, env);
    requireBoolean(cx, c.ty, e.operand.pos);
    return { e: { k: "not", e: c.e }, ty: notType(c.ty), t: c.f, f: c.t };
  }
  if (e.kind === "Binary" && e.op === "&&") {
    const a = checkCond(cx, e.left, env);
    requireBoolean(cx, a.ty, e.left.pos);
    const b = checkCond(cx, e.right, a.t);
    requireBoolean(cx, b.ty, e.right.pos);
    const ty = canBeTruthy(a.ty) ? union(falsyPart(a.ty), b.ty) : a.ty;
    return { e: { k: "and", l: a.e, r: b.e }, ty: ty, t: b.t, f: joinEnvs([a.f, b.f]) };
  }
  if (e.kind === "Binary" && e.op === "||") {
    const a = checkCond(cx, e.left, env);
    requireBoolean(cx, a.ty, e.left.pos);
    const b = checkCond(cx, e.right, a.f);
    requireBoolean(cx, b.ty, e.right.pos);
    const ty = canBeFalsy(a.ty) ? union(truthyPart(a.ty), b.ty) : a.ty;
    return { e: { k: "or", l: a.e, r: b.e }, ty: ty, t: joinEnvs([a.t, b.t]), f: b.f };
  }
  if (e.kind === "Binary" && (e.op === "===" || e.op === "!==")) return checkEquality(cx, e, env);
  const r = checkExpr(cx, e, env, false);
  const t = cloneEnv(env);
  const f = cloneEnv(env);
  const sym = refSym(cx, e);
  if (sym !== undefined && isBooleanType(r.ty)) {
    t.vars.set(varKey(sym), narrowByTruthiness(r.ty, true));
    f.vars.set(varKey(sym), narrowByTruthiness(r.ty, false));
  }
  return { e: r.e, ty: r.ty, t: t, f: f };
}

// ---- Statements ----

function withScope(cx: Cx): Scope {
  const s: Scope = { names: new Map(), parent: cx.scope };
  cx.scope = s;
  return s;
}

function popScope(cx: Cx, s: Scope): void {
  if (s.parent !== undefined) cx.scope = s.parent;
}

function checkBlock(cx: Cx, stmts: Stmt[], env: Env, out: TStmt[]): Env {
  const s = withScope(cx);
  predeclare(cx, s, stmts, false);
  let cur = env;
  for (const st of stmts) cur = checkStmt(cx, st, cur, out);
  popScope(cx, s);
  return cur;
}

// Body of if/while/for: a block's statements are placed directly in the list.
function checkBody(cx: Cx, s: Stmt, env: Env, out: TStmt[]): Env {
  if (s.kind === "Block") return checkBlock(cx, s.body, env, out);
  return checkStmt(cx, s, env, out);
}

function checkVarDecl(cx: Cx, s: VarDecl, env: Env, out: TStmt[]): Env {
  const b = cx.scope.names.get(s.name);
  const annotated = s.type === undefined ? undefined : resolveType(cx, s.type);
  const init = checkValue(cx, s.init, env, annotated);
  if (b === undefined || b.k !== "var") return env;
  const sym = b.sym;
  let declared: Type;
  if (annotated !== undefined) {
    declared = annotated;
    if (!assignable(init.ty, declared)) {
      report(
        cx,
        s.init.pos,
        "Type '" + typeToString(init.ty) + "' is not assignable to type '" + typeToString(declared) + "'.",
      );
    }
  } else {
    declared = s.decl === "const" ? init.ty : widen(init.ty);
  }
  sym.declared = declared;
  sym.ready = true;
  setVar(env, sym, assignmentReduced(declared, init.ty));
  out.push({ k: "decl", sym: sym, init: init.e });
  return env;
}

interface LoopPass {
  cond: TExpr | undefined;
  body: TStmt[];
  update: TExpr | undefined;
  back: Env;
  exit: Env;
  breaks: Env[];
}

// One pass over a loop. `bind` is the variable of a for-of loop: the loop can end before any
// iteration, and every iteration assigns the next element to the variable.
function loopPass(
  cx: Cx,
  head: Env,
  cond: Expr | undefined,
  body: Stmt,
  update: Expr | undefined,
  bind: VarSym | undefined,
): LoopPass {
  const env = cloneEnv(head);
  let condE: TExpr | undefined = undefined;
  let t = env;
  let exit = deadEnv();
  if (bind !== undefined) {
    exit = cloneEnv(env);
    setVar(env, bind, bind.declared);
  }
  if (cond !== undefined) {
    const c = checkCond(cx, cond, env);
    requireBoolean(cx, c.ty, cond.pos);
    condE = c.e;
    t = c.t;
    exit = c.f;
  }
  const ctx: LoopCtx = { breaks: [], conts: [] };
  cx.loops.push(ctx);
  const bodyOut: TStmt[] = [];
  const end = checkBody(cx, body, t, bodyOut);
  cx.loops.pop();
  const back = joinEnvs([end].concat(ctx.conts));
  let updateE: TExpr | undefined = undefined;
  if (update !== undefined) updateE = checkExpr(cx, update, back, true).e;
  return { cond: condE, body: bodyOut, update: updateE, back: back, exit: exit, breaks: ctx.breaks };
}

function checkLoop(
  cx: Cx,
  entry: Env,
  cond: Expr | undefined,
  body: Stmt,
  update: Expr | undefined,
  bind: VarSym | undefined,
): { pass: LoopPass; after: Env } {
  let head = cloneEnv(entry);
  let iter = 0;
  while (iter < 100) {
    cx.dry += 1;
    const p = loopPass(cx, head, cond, body, update, bind);
    cx.dry -= 1;
    const next = joinEnvs([entry, p.back]);
    if (envEquals(next, head)) break;
    head = next;
    iter += 1;
  }
  const pass = loopPass(cx, head, cond, body, update, bind);
  return { pass: pass, after: joinEnvs([pass.exit].concat(pass.breaks)) };
}

function checkStmt(cx: Cx, s: Stmt, env: Env, out: TStmt[]): Env {
  switch (s.kind) {
    case "VarDecl":
      return checkVarDecl(cx, s, env, out);
    case "FuncDecl":
      // Bodies are checked after all top-level statements
      return env;
    case "ExprStmt": {
      const r = checkExpr(cx, s.expr, env, true);
      out.push({ k: "expr", e: r.e });
      return env;
    }
    case "If": {
      const c = checkCond(cx, s.cond, env);
      requireBoolean(cx, c.ty, s.cond.pos);
      const thenOut: TStmt[] = [];
      const envT = checkBody(cx, s.then, c.t, thenOut);
      const elseOut: TStmt[] = [];
      let envF = c.f;
      if (s.else !== undefined) envF = checkBody(cx, s.else, c.f, elseOut);
      out.push({ k: "if", cond: c.e, then: thenOut, els: elseOut });
      return joinEnvs([envT, envF]);
    }
    case "While": {
      const l = checkLoop(cx, env, s.cond, s.body, undefined, undefined);
      const cond = l.pass.cond;
      out.push({ k: "while", cond: cond === undefined ? { k: "bool", v: true } : cond, body: l.pass.body });
      return l.after;
    }
    case "For": {
      const scope = withScope(cx);
      const initOut: TStmt[] = [];
      let cur = env;
      const init = s.init;
      if (init !== undefined) {
        if (init.kind === "VarDecl") {
          predeclare(cx, scope, [init], false);
          cur = checkVarDecl(cx, init, cur, initOut);
        } else {
          initOut.push({ k: "expr", e: checkExpr(cx, init, cur, true).e });
        }
      }
      const l = checkLoop(cx, cur, s.cond, s.body, s.update, undefined);
      popScope(cx, scope);
      out.push({ k: "for", init: initOut, cond: l.pass.cond, update: l.pass.update, body: l.pass.body });
      return l.after;
    }
    case "ForOf":
      return checkForOf(cx, s, env, out);
    case "Return": {
      let value: TExpr | undefined = undefined;
      if (cx.ret === undefined) {
        if (s.value !== undefined) {
          const r = checkExpr(cx, s.value, env, false);
          report(cx, s.value.pos, "Type '" + typeToString(r.ty) + "' is not assignable to type 'void'.");
        }
      } else if (s.value === undefined) {
        report(
          cx,
          s.pos,
          "A function whose declared type is '" + typeToString(cx.ret) + "' must return a value.",
        );
      } else {
        const r = checkValue(cx, s.value, env, cx.ret);
        if (!assignable(r.ty, cx.ret)) {
          report(
            cx,
            s.value.pos,
            "Type '" + typeToString(r.ty) + "' is not assignable to type '" + typeToString(cx.ret) + "'.",
          );
        }
        value = r.e;
      }
      out.push({ k: "return", e: value });
      return deadEnv();
    }
    case "Break":
    case "Continue": {
      const ctx = cx.loops[cx.loops.length - 1];
      if (ctx !== undefined) {
        if (s.kind === "Break") ctx.breaks.push(cloneEnv(env));
        else ctx.conts.push(cloneEnv(env));
      }
      out.push(s.kind === "Break" ? { k: "break" } : { k: "continue" });
      return deadEnv();
    }
    case "Block": {
      const body: TStmt[] = [];
      const after = checkBlock(cx, s.body, env, body);
      out.push({ k: "block", body: body });
      return after;
    }
    case "Empty":
      return env;
  }
}

function checkForOf(cx: Cx, s: Stmt & { kind: "ForOf" }, env: Env, out: TStmt[]): Env {
  // The iterated expression is evaluated in the scope of the loop variable, which is not yet
  // initialized there: `for (const x of x)` throws a ReferenceError
  const scope = withScope(cx);
  const sym = newVarSym(cx, s.name, s.decl === "const", false);
  scope.names.set(s.name, { k: "var", sym: sym });
  const iter = checkExpr(cx, s.iter, env, false);
  const elem = arrayElem(iter.ty);
  if (elem === undefined && iter.ty.length > 0) {
    if (iter.rep === "str") {
      report(cx, s.iter.pos, "for-of over strings is not supported");
    } else {
      report(
        cx,
        s.iter.pos,
        "Type '" + typeToString(iter.ty) +
          "' must have a '[Symbol.iterator]()' method that returns an iterator.",
      );
    }
  }
  sym.declared = elem === undefined ? NEVER : elem;
  sym.ready = true;
  const l = checkLoop(cx, env, undefined, s.body, undefined, sym);
  popScope(cx, scope);
  out.push({ k: "forof", sym: sym, iter: iter.e, body: l.pass.body });
  return l.after;
}

// ---- Program ----

function declareFunction(cx: Cx, top: Scope, f: FuncDecl): void {
  if (top.names.has(f.name)) {
    report(cx, f.pos, "Duplicate identifier '" + f.name + "'.");
    return;
  }
  const params: VarSym[] = [];
  const seen: string[] = [];
  for (const p of f.params) {
    if (seen.includes(p.name)) report(cx, p.pos, "Duplicate identifier '" + p.name + "'.");
    seen.push(p.name);
    const sym = newVarSym(cx, p.name, false, false);
    sym.declared = resolveType(cx, p.type);
    sym.ready = true;
    params.push(sym);
  }
  let ret: Type | undefined = undefined;
  if (!(f.ret.kind === "TPrim" && f.ret.name === "void")) ret = resolveType(cx, f.ret);
  top.names.set(f.name, { k: "func", fn: { name: f.name, params: params, ret: ret, cname: "f_" + f.name } });
}

function checkFunctionBody(cx: Cx, top: Scope, f: FuncDecl): TFunc | undefined {
  const b = top.names.get(f.name);
  if (b === undefined || b.k !== "func") return undefined;
  const fn = b.fn;
  const scope: Scope = { names: new Map(), parent: top };
  for (const p of fn.params) scope.names.set(p.name, { k: "var", sym: p });
  cx.scope = scope;
  cx.inFunc = true;
  cx.ret = fn.ret;
  predeclare(cx, scope, f.body, false);
  const body: TStmt[] = [];
  let env = newEnv();
  for (const s of f.body) env = checkStmt(cx, s, env, body);
  if (!env.dead && fn.ret !== undefined) {
    report(cx, f.pos, "Function lacks ending return statement and return type does not include 'undefined'.");
  }
  cx.scope = top;
  cx.inFunc = false;
  cx.ret = undefined;
  return { sym: fn, body: body };
}

export function check(stmts: Stmt[], diags: Diag[]): TProgram {
  const top: Scope = { names: new Map(), parent: undefined };
  const cx: Cx = { diags: diags, dry: 0, scope: top, loops: [], inFunc: false, ret: undefined, nextId: 0 };
  for (const s of stmts) {
    if (s.kind === "FuncDecl") declareFunction(cx, top, s);
  }
  predeclare(cx, top, stmts, true);
  const main: TStmt[] = [];
  let env = newEnv();
  for (const s of stmts) env = checkStmt(cx, s, env, main);
  const funcs: TFunc[] = [];
  for (const s of stmts) {
    if (s.kind !== "FuncDecl") continue;
    const f = checkFunctionBody(cx, top, s);
    if (f !== undefined) funcs.push(f);
  }
  return { funcs: funcs, main: main };
}
