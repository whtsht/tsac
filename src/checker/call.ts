import { Expr, TypeNode } from "../ast.ts";
import { NATIVE_ERRORS } from "../parser.ts";
import {
  elemRepOfType,
  elemValueRep,
  FuncSym,
  MathFn,
  orUndefinedRep,
  repOfType,
  StrFn,
  strFnRep,
  SymFn,
  symFnRep,
  TExpr,
  VarSym,
} from "../tir.ts";
import {
  arrayElem,
  arrayOf,
  assignable,
  BOOLEAN,
  findProp,
  FnParam,
  hasMember,
  hasTuple,
  isNumberType,
  Member,
  NUMBER,
  ObjType,
  STRING,
  SYMBOL,
  Type,
  typeEquals,
  TypeParamInfo,
  typeToString,
  UNDEFINED,
  union,
  widen,
} from "../types.ts";
import {
  acceptsUndefined,
  arityOk,
  Binding,
  Checked,
  ClassSym,
  coerce,
  coerceTo,
  Cx,
  Env,
  errorResult,
  failed,
  NEVER,
  report,
  reportReceiver,
  requireNumber,
  SPREAD_ARGUMENT,
} from "./context.ts";
import {
  cloneEnv,
  invalidateAll,
  invalidateCall,
  invalidateElements,
  invalidateMissingElements,
  invalidateProperty,
} from "./env.ts";
import { checkCast, checkExpr, checkObjectOf, checkValue } from "./expr.ts";
import { checkMapMethod } from "./map.ts";
import { memberOf, symbolElement, withConstraints } from "./access.ts";
import { invarianceNote, mentionsParam, resolveType, satisfies, substitute } from "./resolve.ts";
import {
  addCall,
  callableBeforeInit,
  checkAccess,
  checkNewClass,
  checkStaticCall,
  classNamed,
  classOf,
  findAccessor,
  findMethod,
  instantiateFn,
  isThis,
  reportMisplacedSuper,
  toStringsOf,
} from "./class.ts";
import { lookup, namespaceMember, newVarSym } from "./names.ts";
import { checkFnCall, onlyFn } from "./closure.ts";

function isBuiltinObject(cx: Cx, e: Expr, name: string): boolean {
  return e.kind === "Ident" && e.name === name && lookup(cx, name) === undefined;
}

export function checkCall(cx: Cx, e: Expr & { kind: "Call" }, env: Env): Checked {
  const outer = cx.spreadCall;
  const call: { args: Expr[]; temps: VarSym[] } = { args: e.args, temps: [] };
  cx.spreadCall = call;
  const r = dispatchCall(cx, e, env);
  cx.spreadCall = outer;
  if (failed(r)) return r;
  let out = r.e;
  for (const sym of call.temps) {
    const init = coerceTo({ e: { k: "undef" }, ty: UNDEFINED, rep: "val" }, sym.declared);
    out = { k: "let", sym: sym, init: init, body: out };
  }
  return { e: out, ty: r.ty, rep: r.rep };
}

// As tsc's getEffectiveCallArguments, a spread argument of a tuple type that reaches a parameter other than a rest
// parameter stands for one argument per element. The argument list assigns the tuple, where the spread is, to a
// variable that checkCall declares around the call, so the callee, the receiver and the arguments are evaluated
// in source order (ECMA-262 ArgumentListEvaluation). The arguments in front of the spread are checked before it
// and passed on as Checked, so every argument is checked once (once per pass of inferCall) and in source order.
// A contextSensitive one, an arrow function or an empty array, is left to be checked against its parameter: its
// evaluation has no effect.
// fixed is the number of parameters that are not a rest parameter, and expected gives their types.
export function spreadTuples(
  cx: Cx,
  given: Expr[],
  env: Env,
  expected: (i: number) => Type | undefined,
  fixed: number,
): Expr[] | undefined {
  const call = cx.spreadCall;
  if (call === undefined || call.args !== given) return given;
  let out: Expr[] = [];
  for (const a of given) {
    if (a.kind !== "Spread" || out.length >= fixed) {
      out.push(a);
      continue;
    }
    const front: Expr[] = [];
    for (const b of out) {
      if (b.kind === "Checked" || contextSensitive(b)) {
        front.push(b);
        continue;
      }
      const r = checkValue(cx, b, env, expected(front.length));
      front.push({ kind: "Checked", e: r.e, ty: r.ty, rep: r.rep, pos: b.pos });
    }
    out = front;
    const r = checkExpr(cx, a.expr, env, false);
    if (failed(r)) return undefined;
    const m = r.ty.length === 1 ? r.ty[0] : undefined;
    const tuple = m !== undefined && m.k === "arr" ? m.tuple : undefined;
    if (tuple === undefined || tuple.length === 0) {
      report(cx, a.pos, SPREAD_ARGUMENT);
      return undefined;
    }
    const sym = newVarSym(cx, "spread", false, false, a.pos);
    sym.cname = "v_tmp_" + sym.id;
    sym.declared = union(r.ty, UNDEFINED);
    sym.ready = true;
    call.temps.push(sym);
    const assign: TExpr = { k: "assign", target: { k: "var", sym: sym }, value: coerceTo(r, sym.declared) };
    for (let k = 0; k < tuple.length; k++) {
      const held = coerce(
        { e: { k: "var", sym: sym }, ty: sym.declared, rep: repOfType(sym.declared) },
        "arr",
      );
      const arr: TExpr = k === 0 ? { k: "seq", first: assign, then: held } : held;
      const index: Expr = {
        kind: "Index",
        object: { kind: "Checked", e: arr, ty: r.ty, rep: "arr", pos: a.pos },
        index: { kind: "Num", value: k, pos: a.pos },
        pos: a.pos,
      };
      const v = checkExpr(cx, index, env, false);
      out.push({ kind: "Checked", e: v.e, ty: v.ty, rep: v.rep, pos: a.pos });
    }
  }
  return out;
}

function dispatchCall(cx: Cx, e: Expr & { kind: "Call" }, env: Env): Checked {
  const callee = e.callee.kind === "Index" ? symbolElement(cx, e.callee) ?? e.callee : e.callee;
  if (callee !== e.callee) {
    return checkCall(
      cx,
      { kind: "Call", callee: callee, typeArgs: e.typeArgs, args: e.args, pos: e.pos },
      env,
    );
  }
  if (callee.kind === "Member" && isBuiltinObject(cx, callee.object, "console") && callee.name === "log") {
    const args: TExpr[] = [];
    let i = 0;
    for (const a of e.args) {
      const r = checkExpr(cx, a, env, false);
      if (!isPrimitiveType(r.ty)) {
        report(
          cx,
          a.pos,
          "console.log arguments must be of a primitive type (got '" + typeToString(r.ty) + "')",
        );
      }
      if (hasMember(r.ty, "sym")) {
        report(cx, a.pos, "console.log of a symbol is not supported; use String(symbol)");
      }
      if (i === 0 && e.args.length > 1 && hasMember(r.ty, "str") && !isFormatFree(r.ty)) {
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
  if (callee.kind === "Member" && isBuiltinObject(cx, callee.object, "Math")) {
    const mathFn = mathFunction(callee.name);
    if (mathFn !== undefined) {
      const variadic = mathFn === "max" || mathFn === "min";
      if (!variadic && !arityOk(cx, e.pos, e.args.length, 1, 1)) return errorResult();
      const args: TExpr[] = [];
      for (const a of e.args) {
        const r = checkExpr(cx, a, env, false);
        requireNumber(cx, r, a.pos);
        args.push(r.e);
      }
      return { e: { k: "math", fn: mathFn, args: args }, ty: NUMBER, rep: "f64" };
    }
  }
  if (
    callee.kind === "Member" && isBuiltinObject(cx, callee.object, "String") && callee.name === "fromCharCode"
  ) {
    if (onlyArg(cx, e, "String.fromCharCode") === undefined) return errorResult();
    const args = checkArgs(cx, e, env, undefined, [NUMBER], 1, []);
    if (args === undefined) return errorResult();
    return strFnResult("fromCharCode", args);
  }
  if (callee.kind === "Ident" && callee.name === "Symbol" && lookup(cx, "Symbol") === undefined) {
    // ECMA-262 20.4.1.1: Symbol(description) makes a new symbol; new Symbol() throws a TypeError.
    const args = checkArgs(cx, e, env, undefined, [STRING], 0, []);
    if (args === undefined) return errorResult();
    return symFnResult(args.length === 0 ? "anon" : "new", args);
  }
  if (callee.kind === "Member" && isBuiltinObject(cx, callee.object, "Symbol") && callee.name === "for") {
    if (onlyArg(cx, e, "Symbol.for") === undefined) return errorResult();
    const args = checkArgs(cx, e, env, undefined, [STRING], 1, []);
    if (args === undefined) return errorResult();
    return symFnResult("for", args);
  }
  if (callee.kind === "Ident" && callee.name === "String" && lookup(cx, "String") === undefined) {
    // ECMA-262 22.1.1.1 converts a symbol to its descriptive string; zelk supports no other argument.
    const a = onlyArg(cx, e, "String");
    if (a === undefined) return errorResult();
    const r = checkExpr(cx, a, env, false);
    if (failed(r)) return errorResult();
    if (!typeEquals(r.ty, SYMBOL)) {
      report(cx, a.pos, "String(value) is only supported for a symbol (got '" + typeToString(r.ty) + "')");
      return errorResult();
    }
    return { e: { k: "tostr", e: r.e }, ty: STRING, rep: "str" };
  }
  if (callee.kind === "Ident" && callee.name === "parseInt" && lookup(cx, "parseInt") === undefined) {
    const args = checkArgs(cx, e, env, undefined, [STRING, NUMBER], 1, [{ k: "num", v: 0 }]);
    if (args === undefined) return errorResult();
    return strFnResult("parseInt", args);
  }
  const global = callee.kind === "Ident" ? globalFunction(callee.name) : undefined;
  if (callee.kind === "Ident" && global !== undefined && lookup(cx, callee.name) === undefined) {
    if (onlyArg(cx, e, callee.name) === undefined) return errorResult();
    const args = checkArgs(cx, e, env, undefined, [global === "isNaN" ? NUMBER : STRING], 1, []);
    if (args === undefined) return errorResult();
    return strFnResult(global, args);
  }
  let b: Binding | undefined = undefined;
  if (callee.kind === "Member") {
    const owner = classNamed(cx, callee.object);
    if (owner !== undefined) return checkStaticCall(cx, e, callee, owner, env);
    const ns = namespaceMember(cx, callee);
    if (!ns.isNamespace) return checkMethodCall(cx, e, callee, env);
    if (ns.binding === undefined) return errorResult();
    b = ns.binding;
  } else if (callee.kind !== "Ident") {
    const f = checkExpr(cx, callee, env, false);
    if (failed(f)) return errorResult();
    if (e.typeArgs !== undefined) return rejectTypeArgs(cx, e);
    return checkFnCall(cx, f, e.args, e.pos, env);
  } else if (callee.name === "super") {
    reportMisplacedSuper(cx, callee.pos);
    return errorResult();
  } else {
    b = lookup(cx, callee.name);
    if (b === undefined) {
      report(cx, callee.pos, "Cannot find name '" + callee.name + "'.");
      return errorResult();
    }
  }
  if (b.k === "var") {
    const f = checkExpr(cx, callee, env, false);
    if (failed(f)) return errorResult();
    if (e.typeArgs !== undefined) return rejectTypeArgs(cx, e);
    return checkFnCall(cx, f, e.args, e.pos, env);
  }
  if (
    b.k === "class" && callee.kind === "Ident" &&
    (callee.name === "Error" || NATIVE_ERRORS.includes(callee.name))
  ) {
    // ECMA-262 20.5.1.1 and 20.5.6.1.1: Error(message) creates an error as new Error(message) does.
    const made: Expr & { kind: "New" } = {
      kind: "New",
      callee: callee.name,
      typeArgs: undefined,
      args: e.args,
      pos: e.pos,
    };
    return checkNewClass(cx, made, b.cls, env);
  }
  if (b.k !== "func") {
    report(cx, callee.pos, "This expression is not callable.");
    return errorResult();
  }
  return checkFuncCall(cx, b.fn, e, env);
}

export function checkFuncCall(cx: Cx, fn: FuncSym, e: Expr & { kind: "Call" }, env: Env): Checked {
  if (fn.typeParams.length > 0) return checkGenericCall(cx, fn, e, env, undefined);
  if (!expectNoTypeArgs(cx, e)) return errorResult();
  recordCall(cx, fn, e.pos);
  const args = checkCallArgs(cx, e.args, e.pos, env, fn.params, fn.required, fn.rest);
  if (args === undefined) return errorResult();
  invalidateCall(cx, env, fn);
  return {
    e: { k: "call", fn: fn, args: args },
    ty: fn.ret === undefined ? NEVER : fn.ret,
    rep: repOfType(fn.ret),
  };
}

// The call of a function without type parameters.
function expectNoTypeArgs(cx: Cx, e: Expr & { kind: "Call" }): boolean {
  if (e.typeArgs === undefined) return true;
  report(cx, e.pos, "Expected 0 type arguments, but got " + e.typeArgs.length + ".");
  return false;
}

// The call of a built-in method or of a function value: zelk infers their type arguments.
function rejectTypeArgs(cx: Cx, e: Expr & { kind: "Call" }): Checked {
  report(cx, e.pos, "type arguments are only supported on calls of declared functions and methods");
  return errorResult();
}

export function inferCall(
  cx: Cx,
  typeParams: TypeParamInfo[],
  given: Expr[],
  pos: number,
  env: Env,
  params: VarSym[],
  required: number,
  rest: boolean,
  typeArgs: TypeNode[] | undefined,
): { args: TExpr[]; map: Map<number, Type> } | undefined {
  const map = new Map<number, Type>();
  const names = new Map<number, string>();
  for (const tp of typeParams) names.set(tp.id, tp.name);
  const declared = (i: number): Type | undefined => {
    const p = params[i];
    return p === undefined || mentionsParam(p.declared) ? undefined : p.declared;
  };
  const instantiated = (i: number): Type | undefined => {
    const p = params[i];
    return p === undefined ? undefined : substitute(cx, p.declared, map, pos);
  };
  // The argument list with its tuple spreads expanded; the arguments in front of a spread are checked against
  // expected (see spreadTuples).
  const argList = (expected: (i: number) => Type | undefined, at: Env): Expr[] | undefined => {
    const spread = spreadTuples(cx, given, at, expected, rest ? params.length - 1 : params.length);
    if (spread === undefined) return undefined;
    const out = rest ? packRest(cx, spread, params.length, required, pos) : fixedArgs(cx, spread);
    if (out === undefined || !arityOk(cx, pos, out.length, required, params.length)) return undefined;
    return out;
  };
  // tsc infers the type arguments from the arguments (inferTypeArguments), then checks every argument against its
  // instantiated parameter type (getSignatureApplicabilityError). Here the arguments are checked once, in source
  // order, to infer the type arguments, unless one of them needs its instantiated parameter type as its contextual
  // type; then that first pass runs without diagnostics on a copy of the flow environment, and every argument is
  // checked again in source order below, so that each sees the flow effects of the arguments evaluated before it.
  // A tuple spread is expanded once, and its elements are checked once, unless an argument in front of the first
  // spread needs that context: spreadTuples checks it before the spread, so then each pass expands the spreads,
  // and the first drops the variables of its spreads. With type arguments, tsc instantiates the signature first,
  // so there is only the second pass.
  let checked: (Checked | undefined)[] = [];
  let argExprs: Expr[] | undefined;
  if (typeArgs !== undefined) {
    if (
      !explicitTypeArgs(cx, typeParams, typeArgs, map, pos) || !completeTypeArgs(cx, typeParams, map, pos)
    ) {
      return undefined;
    }
    argExprs = argList(instantiated, env);
  } else {
    let spread = 0;
    while (spread < given.length && given[spread]?.kind !== "Spread") spread += 1;
    const expandTwice = spread < given.length && needsContext(given.slice(0, spread), params, names);
    const plain = expandTwice ? undefined : argList(declared, env);
    if (!expandTwice && plain === undefined) return undefined;
    if (plain !== undefined && !needsContext(plain, params, names)) {
      checked = inferenceArgs(cx, plain, params, env);
      if (!inferTypeArgs(cx, typeParams, params, checked, names, map, pos)) return undefined;
      argExprs = plain;
    } else {
      const call = cx.spreadCall;
      const temps = call === undefined ? 0 : call.temps.length;
      cx.dry += 1;
      const inner = cloneEnv(env);
      const first = plain ?? argList(declared, inner);
      const ok = first !== undefined &&
        inferTypeArgs(cx, typeParams, params, inferenceArgs(cx, first, params, inner), names, map, pos);
      cx.dry -= 1;
      while (call !== undefined && call.temps.length > temps) call.temps.pop();
      if (!ok) {
        // The arguments are checked again to report their own errors, which tsc reports when inference fails.
        const again = plain ?? argList(declared, env);
        if (again !== undefined) {
          inferTypeArgs(cx, typeParams, params, inferenceArgs(cx, again, params, env), names, new Map(), pos);
        }
        return undefined;
      }
      argExprs = plain ?? argList(instantiated, env);
    }
  }
  if (argExprs === undefined) return undefined;
  const args: TExpr[] = [];
  for (let i = 0; i < params.length; i++) {
    const p = params[i];
    if (p === undefined) break;
    const pt = substitute(cx, p.declared, map, pos);
    const a = argExprs[i];
    if (a === undefined) {
      args.push(coerceTo({ e: { k: "undef" }, ty: UNDEFINED, rep: "val" }, pt));
      continue;
    }
    const c = checked[i];
    args.push(argTo(cx, a.pos, c === undefined ? checkValue(cx, a, env, pt) : c, pt));
  }
  return { args: args, map: map };
}

// Whether an argument other than a context-sensitive one has a parameter type that mentions a type parameter
// that inferFrom cannot bind from it, such as 'T' in '{ v: T | null }'.
function needsContext(argExprs: Expr[], params: VarSym[], names: Map<number, string>): boolean {
  for (let i = 0; i < argExprs.length; i++) {
    const a = argExprs[i];
    const p = params[i];
    if (a === undefined || p === undefined) break;
    if (!contextSensitive(a) && mentionsParam(p.declared) && !inferable(p.declared, names)) return true;
  }
  return false;
}

// Checks the arguments in source order for inference: a context-sensitive argument is left out, as tsc leaves it
// out, and an argument whose parameter type mentions a type parameter is checked without a contextual type.
function inferenceArgs(cx: Cx, argExprs: Expr[], params: VarSym[], env: Env): (Checked | undefined)[] {
  const out: (Checked | undefined)[] = [];
  for (let i = 0; i < argExprs.length; i++) {
    const a = argExprs[i];
    const p = params[i];
    if (a === undefined || p === undefined) break;
    const expected = mentionsParam(p.declared) ? undefined : p.declared;
    out.push(contextSensitive(a) ? undefined : checkValue(cx, a, env, expected));
  }
  return out;
}

function inferTypeArgs(
  cx: Cx,
  typeParams: TypeParamInfo[],
  params: VarSym[],
  checked: (Checked | undefined)[],
  names: Map<number, string>,
  map: Map<number, Type>,
  pos: number,
): boolean {
  for (let i = 0; i < checked.length; i++) {
    const c = checked[i];
    const p = params[i];
    if (c === undefined || p === undefined || failed(c)) continue;
    if (!inferFrom(cx, p.declared, c.ty, names, map, pos)) return false;
  }
  return completeTypeArgs(cx, typeParams, map, pos);
}

// Gives the type parameters without a type argument their defaults and checks the constraints.
function completeTypeArgs(cx: Cx, typeParams: TypeParamInfo[], map: Map<number, Type>, pos: number): boolean {
  for (const tp of typeParams) {
    let t = map.get(tp.id);
    if (t === undefined && tp.default !== undefined) {
      t = substitute(cx, tp.default, map, pos);
      map.set(tp.id, t);
    }
    if (t === undefined) {
      report(
        cx,
        pos,
        "the type argument for '" + tp.name + "' cannot be inferred from the arguments (tsc infers " +
          "'unknown'); zelk requires it to appear in the type of an argument other than an arrow function with unannotated parameters",
      );
      return false;
    }
    const c = tp.constraint;
    if (c === undefined) continue;
    const ct = substitute(cx, c, map, pos);
    if (!satisfies(cx, t, ct)) {
      report(
        cx,
        pos,
        "Type '" + typeToString(t) + "' does not satisfy the constraint '" + typeToString(ct) + "'.",
      );
      return false;
    }
  }
  return true;
}

// Binds the type parameters to the type arguments of the call; the parameters after them take their defaults.
function explicitTypeArgs(
  cx: Cx,
  typeParams: TypeParamInfo[],
  typeArgs: TypeNode[],
  map: Map<number, Type>,
  pos: number,
): boolean {
  const min = minTypeArgs(typeParams);
  if (typeArgs.length < min || typeArgs.length > typeParams.length) {
    const expected = min === typeParams.length ? "" + min : min + "-" + typeParams.length;
    report(cx, pos, "Expected " + expected + " type arguments, but got " + typeArgs.length + ".");
    return false;
  }
  for (let i = 0; i < typeArgs.length; i++) {
    const tp = typeParams[i];
    const node = typeArgs[i];
    if (tp !== undefined && node !== undefined) map.set(tp.id, resolveType(cx, node));
  }
  return true;
}

function minTypeArgs(typeParams: TypeParamInfo[]): number {
  let min = 0;
  for (const tp of typeParams) {
    if (tp.default === undefined) min += 1;
  }
  return min;
}

// tsc's hasCorrectTypeArgumentArity.
function typeArgsFit(sig: FuncSym, typeArgs: TypeNode[] | undefined): boolean {
  if (typeArgs === undefined) return true;
  return minTypeArgs(sig.typeParams) <= typeArgs.length && typeArgs.length <= sig.typeParams.length;
}

export function contextSensitive(e: Expr): boolean {
  if (e.kind === "ArrayLit") return e.elems.length === 0;
  if (e.kind !== "Arrow") return false;
  for (const p of e.params) {
    if (p.type === undefined) return true;
  }
  return false;
}

// Whether inferFrom can bind a type parameter in names from an argument of type pt.
function inferable(pt: Type, names: Map<number, string>): boolean {
  for (const m of pt) {
    if (m.k === "param" && names.has(m.param.id)) return true;
    if (m.k === "arr" && inferable(m.elem, names)) return true;
    if (m.k === "fn") {
      if (m.ret !== undefined && inferable(m.ret, names)) return true;
      for (const p of m.params) {
        if (inferable(p.type, names)) return true;
      }
    }
    if (m.k === "obj") {
      for (const a of m.obj.typeArgs) {
        if (inferable(a, names)) return true;
      }
    }
  }
  return false;
}

function inferFrom(
  cx: Cx,
  pt: Type,
  at: Type,
  names: Map<number, string>,
  map: Map<number, Type>,
  pos: number,
): boolean {
  let bare: (Member & { k: "param" }) | undefined = undefined;
  const rest: Member[] = [];
  for (const m of pt) {
    if (m.k === "param" && names.has(m.param.id) && bare === undefined) bare = m;
    else rest.push(m);
  }
  if (bare !== undefined) {
    const left: Member[] = [];
    for (const m of at) {
      if (!assignable([m], rest)) left.push(m);
    }
    if (left.length === 0) return true;
    const t = widen(left);
    const known = map.get(bare.param.id);
    if (known === undefined) {
      map.set(bare.param.id, t);
      return true;
    }
    if (typeEquals(known, t)) return true;
    report(
      cx,
      pos,
      "the type argument for '" + bare.param.name + "' is inferred as both '" + typeToString(known) +
        "' and '" + typeToString(t) + "' (zelk does not infer a common type)",
    );
    return false;
  }
  for (const x of pt) {
    for (const y of at) {
      if (x.k === "arr" && y.k === "arr") {
        const xs = x.tuple !== undefined && y.tuple?.length === x.tuple.length ? x.tuple : [x.elem];
        const ys = x.tuple !== undefined && y.tuple?.length === x.tuple.length ? y.tuple : [y.elem];
        for (let i = 0; i < xs.length; i++) {
          const p = xs[i];
          const q = ys[i];
          if (p !== undefined && q !== undefined && !inferFrom(cx, p, q, names, map, pos)) return false;
        }
      }
      if (x.k === "fn" && y.k === "fn" && x.params.length === y.params.length) {
        for (let i = 0; i < x.params.length; i++) {
          const p = x.params[i];
          const q = y.params[i];
          if (p !== undefined && q !== undefined && !inferFrom(cx, p.type, q.type, names, map, pos)) {
            return false;
          }
        }
        if (x.ret !== undefined && y.ret !== undefined && !inferFrom(cx, x.ret, y.ret, names, map, pos)) {
          return false;
        }
      }
      if (x.k !== "obj" || y.k !== "obj" || x.obj.typeArgs.length === 0) continue;
      const generic = x.obj.generic === undefined ? x.obj : x.obj.generic;
      let o: ObjType | undefined = y.obj;
      while (o !== undefined && (o.generic === undefined ? o : o.generic) !== generic) o = o.base;
      if (o === undefined) continue;
      for (let i = 0; i < x.obj.typeArgs.length; i++) {
        const p = x.obj.typeArgs[i];
        const q = o.typeArgs[i];
        if (p !== undefined && q !== undefined && !inferFrom(cx, p, q, names, map, pos)) return false;
      }
    }
  }
  return true;
}

export function checkGenericCall(
  cx: Cx,
  fn: FuncSym,
  e: Expr & { kind: "Call" },
  env: Env,
  recv: TExpr | undefined,
): Checked {
  const params = recv === undefined ? fn.params : fn.params.slice(1);
  const required = recv === undefined ? fn.required : fn.required - 1;
  const r = inferCall(cx, fn.typeParams, e.args, e.pos, env, params, required, fn.rest, e.typeArgs);
  if (r === undefined) return errorResult();
  let concrete = true;
  for (const t of r.map.values()) {
    if (mentionsParam(t)) concrete = false;
  }
  const inst = concrete ? instantiateFn(cx, fn, r.map) : fn;
  if (inst === undefined) return errorResult();
  recordCall(cx, inst, e.pos);
  invalidateCall(cx, env, inst);
  const ret = fn.ret === undefined ? undefined : substitute(cx, fn.ret, r.map, e.pos);
  const out: TExpr = { k: "call", fn: inst, args: recv === undefined ? r.args : [recv].concat(r.args) };
  return { e: out, ty: ret === undefined ? NEVER : ret, rep: repOfType(ret) };
}

export function recordCall(cx: Cx, fn: FuncSym, pos: number): void {
  if (cx.func === undefined) cx.topCalls.push({ callee: fn, pos: pos, done: cx.topDone });
  else addCall(cx, cx.func, fn.cname);
}

export function recordRead(cx: Cx, sym: VarSym): void {
  if (cx.func === undefined) return;
  const reads = cx.reads.get(cx.func);
  if (reads === undefined) cx.reads.set(cx.func, [sym]);
  else reads.push(sym);
}

export function notEvaluatedMessage(name: string): string {
  return "'" + name + "' is read before the module that declares it has been evaluated (JavaScript " +
    "throws a ReferenceError; in an import cycle, a module can be evaluated before a module it imports)";
}

// Collects the arguments for a rest parameter into an array literal, as a Java compiler collects the
// arguments of a variable arity method (JLS 15.12.4.2), and passes undefined for the omitted optional
// parameters before it. count is the number of parameters.
export function packRest(
  cx: Cx,
  args: Expr[],
  count: number,
  required: number,
  pos: number,
): Expr[] | undefined {
  if (args.length < required) {
    report(cx, pos, "Expected at least " + required + " arguments, but got " + args.length + ".");
    return undefined;
  }
  const fixed = count - 1;
  const out: Expr[] = [];
  for (let i = 0; i < fixed; i++) {
    const a = args[i];
    if (a !== undefined && a.kind === "Spread") {
      report(cx, a.pos, SPREAD_ARGUMENT);
      return undefined;
    }
    out.push(a === undefined ? { kind: "Ident", name: "undefined", pos: pos } : a);
  }
  const elems = args.slice(fixed);
  const first = elems[0];
  out.push({ kind: "ArrayLit", elems: elems, pos: first === undefined ? pos : first.pos });
  return out;
}

// The arguments of a call of a function without a rest parameter, which cannot take a spread argument.
function fixedArgs(cx: Cx, args: Expr[]): Expr[] | undefined {
  for (const a of args) {
    if (a.kind === "Spread") {
      report(cx, a.pos, SPREAD_ARGUMENT);
      return undefined;
    }
  }
  return args;
}

export function checkCallArgs(
  cx: Cx,
  given: Expr[],
  pos: number,
  env: Env,
  params: VarSym[],
  required: number,
  rest: boolean,
): TExpr[] | undefined {
  const spread = spreadTuples(
    cx,
    given,
    env,
    (i) => params[i]?.declared,
    rest ? params.length - 1 : params.length,
  );
  if (spread === undefined) return undefined;
  const argExprs = rest ? packRest(cx, spread, params.length, required, pos) : fixedArgs(cx, spread);
  if (argExprs === undefined) return undefined;
  if (!arityOk(cx, pos, argExprs.length, required, params.length)) return undefined;
  const args: TExpr[] = [];
  let i = 0;
  for (const a of argExprs) {
    const p = params[i];
    if (p === undefined) break;
    args.push(argTo(cx, a.pos, checkValue(cx, a, env, p.declared), p.declared));
    i += 1;
  }
  while (i < params.length) {
    const p = params[i];
    if (p !== undefined) args.push(coerceTo({ e: { k: "undef" }, ty: UNDEFINED, rep: "val" }, p.declared));
    i += 1;
  }
  return args;
}

function checkPropCall(
  cx: Cx,
  e: Expr & { kind: "Call" },
  callee: Expr & { kind: "Member" },
  obj: Checked,
  env: Env,
): Checked {
  if (e.typeArgs !== undefined) return rejectTypeArgs(cx, e);
  const f = memberOf(cx, callee, obj, env);
  if (failed(f)) return errorResult();
  return checkFnCall(cx, f, e.args, e.pos, env);
}

function checkClassMethodCall(
  cx: Cx,
  e: Expr & { kind: "Call" },
  callee: Expr & { kind: "Member" },
  obj: Checked,
  cls: ClassSym,
  env: Env,
): Checked {
  const fn = findMethod(cls, callee.name);
  if (fn === undefined && callee.name === "toString") {
    if (!arityOk(cx, e.pos, e.args.length, 0, 0)) return errorResult();
    for (const f of toStringsOf(cx, obj.ty)) {
      recordCall(cx, f, e.pos);
      invalidateCall(cx, env, f);
    }
    return { e: { k: "tostr", e: obj.e }, ty: STRING, rep: "str" };
  }
  if (fn === undefined) {
    if (findProp(cls.obj, callee.name) !== undefined || findAccessor(cls, callee.name) !== undefined) {
      return checkPropCall(cx, e, callee, obj, env);
    }
    report(cx, callee.pos, "Property '" + callee.name + "' does not exist on type '" + cls.name + "'.");
    return errorResult();
  }
  if (!checkAccess(cx, cls, callee.name, callee.name, callee.pos)) return errorResult();
  if (fn.typeParams.length > 0) return checkGenericCall(cx, fn, e, env, obj.e);
  if (fn.overloads.length > 0) return checkOverloadCall(cx, e, obj, cls, fn, env);
  if (!expectNoTypeArgs(cx, e)) return errorResult();
  recordCall(cx, fn, e.pos);
  const args = checkCallArgs(cx, e.args, e.pos, env, fn.params.slice(1), fn.required - 1, fn.rest);
  if (args === undefined) return errorResult();
  invalidateCall(cx, env, fn);
  return methodCall(fn, obj, cls, args);
}

function methodCall(fn: FuncSym, obj: Checked, cls: ClassSym, args: TExpr[]): Checked {
  return {
    e: {
      k: "method",
      fn: fn,
      args: [obj.e].concat(args),
      cls: cls.desc,
      possibleCallees: [],
      direct: undefined,
    },
    ty: fn.ret === undefined ? NEVER : fn.ret,
    rep: repOfType(fn.ret),
  };
}

// Calls the implementation of an overloaded method with the arguments that the overload signature that
// tsc's chooseOverload picks accepts: the first signature, in declaration order, whose parameters accept
// the arguments. The call has the signature's return type; a value of the implementation's return type
// that the signature's return type does not include is checked at run time, as by 'as'.
function checkOverloadCall(
  cx: Cx,
  e: Expr & { kind: "Call" },
  obj: Checked,
  cls: ClassSym,
  fn: FuncSym,
  env: Env,
): Checked {
  if (e.typeArgs !== undefined && !overloadTypeArgsFit(cx, fn.overloads, e.typeArgs.length, e.pos)) {
    return errorResult();
  }
  const sig = chooseOverload(cx, fn.overloads, e.args, e.typeArgs, env);
  if (sig === undefined) {
    report(cx, e.pos, "No overload matches this call.");
    return errorResult();
  }
  recordCall(cx, fn, e.pos);
  const params = sig.params.slice(1);
  let map = new Map<number, Type>();
  let checked: TExpr[] | undefined = undefined;
  if (sig.typeParams.length > 0) {
    const r = inferCall(
      cx,
      sig.typeParams,
      e.args,
      e.pos,
      env,
      params,
      sig.required - 1,
      sig.rest,
      e.typeArgs,
    );
    if (r !== undefined) {
      checked = r.args;
      map = r.map;
    }
  } else {
    checked = checkCallArgs(cx, e.args, e.pos, env, params, sig.required - 1, sig.rest);
  }
  if (checked === undefined) return errorResult();
  invalidateCall(cx, env, fn);
  const args: TExpr[] = [];
  for (let i = 1; i < fn.params.length; i++) {
    const p = fn.params[i];
    const q = sig.params[i];
    const a = checked[i - 1];
    if (p === undefined) break;
    const t = q === undefined ? UNDEFINED : substitute(cx, q.declared, map, e.pos);
    const r: Checked = a === undefined
      ? { e: { k: "undef" }, ty: UNDEFINED, rep: "val" }
      : { e: a, ty: t, rep: repOfType(t) };
    args.push(coerceTo(r, p.declared));
  }
  const call = methodCall(fn, obj, cls, args);
  const ret = sig.ret === undefined ? undefined : substitute(cx, sig.ret, map, e.pos);
  if (ret === undefined) return { e: call.e, ty: NEVER, rep: "void" };
  if (assignable(call.ty, ret)) return { e: coerceTo(call, ret), ty: ret, rep: repOfType(ret) };
  return checkCast(cx, call, ret, e.pos);
}

// tsc's getTypeArgumentArityError for overloads, without its message for a count between two signatures' counts:
// reports the call when no signature takes count type arguments.
function overloadTypeArgsFit(cx: Cx, sigs: FuncSym[], count: number, pos: number): boolean {
  let below = -1;
  let above = -1;
  for (const sig of sigs) {
    const min = minTypeArgs(sig.typeParams);
    const max = sig.typeParams.length;
    if (min <= count && count <= max) return true;
    if (min > count && (above < 0 || min < above)) above = min;
    if (max < count && max > below) below = max;
  }
  report(cx, pos, "Expected " + (below >= 0 ? below : above) + " type arguments, but got " + count + ".");
  return false;
}

function chooseOverload(
  cx: Cx,
  sigs: FuncSym[],
  args: Expr[],
  typeArgs: TypeNode[] | undefined,
  env: Env,
): FuncSym | undefined {
  const fits: FuncSym[] = [];
  for (const sig of sigs) {
    const arity = args.length + 1 >= sig.required && (sig.rest || args.length + 1 <= sig.params.length);
    if (arity && typeArgsFit(sig, typeArgs)) fits.push(sig);
  }
  if (fits.length <= 1) return fits[0];
  for (const sig of fits) {
    cx.dry += 1;
    const ok = accepts(cx, sig, args, typeArgs, cloneEnv(env));
    cx.dry -= 1;
    if (ok) return sig;
  }
  return undefined;
}

function accepts(cx: Cx, sig: FuncSym, args: Expr[], typeArgs: TypeNode[] | undefined, env: Env): boolean {
  const params = sig.params.slice(1);
  if (sig.typeParams.length > 0) {
    return inferCall(cx, sig.typeParams, args, 0, env, params, sig.required - 1, sig.rest, typeArgs) !==
      undefined;
  }
  const exprs = sig.rest ? packRest(cx, args, params.length, sig.required - 1, 0) : fixedArgs(cx, args);
  if (exprs === undefined) return false;
  for (let i = 0; i < exprs.length; i++) {
    const a = exprs[i];
    const p = params[i];
    if (a === undefined || p === undefined) break;
    const r = checkValue(cx, a, env, p.declared);
    if (failed(r) || !assignable(r.ty, p.declared)) return false;
  }
  return true;
}

function isPrimitiveType(t: Type): boolean {
  for (const m of t) {
    if (m.k === "arr" || m.k === "map" || m.k === "obj" || m.k === "fn" || m.k === "unknown") return false;
  }
  return true;
}

function globalFunction(name: string): StrFn | undefined {
  if (name === "isNaN" || name === "encodeURI" || name === "encodeURIComponent") return name;
  if (name === "decodeURI" || name === "decodeURIComponent") return name;
  return undefined;
}

function mathFunction(name: string): MathFn | undefined {
  if (name === "floor" || name === "sqrt" || name === "abs" || name === "round") return name;
  if (name === "max" || name === "min" || name === "sin" || name === "cos") return name;
  return undefined;
}

export function rejectUnknown(cx: Cx, t: Type, pos: number, what: string): void {
  if (hasMember(t, "unknown")) {
    report(cx, pos, what + " a value of type 'unknown' is not supported (use typeof or 'as' first)");
  }
}

function isFormatFree(t: Type): boolean {
  for (const m of t) {
    if (m.k !== "str" || m.lit === undefined || m.lit.includes("%")) return false;
  }
  return true;
}

interface StringMethod {
  fn: StrFn;
  params: Type[];
  required: number;
  defaults: TExpr[];
}

function stringMethod(name: string): StringMethod | undefined {
  const zero: TExpr = { k: "num", v: 0 };
  switch (name) {
    case "charCodeAt":
      return { fn: "charCodeAt", params: [NUMBER], required: 1, defaults: [] };
    case "charAt":
      return { fn: "charAt", params: [NUMBER], required: 1, defaults: [] };
    case "slice":
      return {
        fn: "slice",
        params: [NUMBER, NUMBER],
        required: 0,
        defaults: [zero, { k: "num", v: Infinity }],
      };
    case "substring":
      return {
        fn: "substring",
        params: [NUMBER, NUMBER],
        required: 1,
        defaults: [{ k: "num", v: Infinity }],
      };
    case "startsWith":
      return { fn: "startsWith", params: [STRING, NUMBER], required: 1, defaults: [zero] };
    case "includes":
      return { fn: "includes", params: [STRING, NUMBER], required: 1, defaults: [zero] };
    case "indexOf":
      return { fn: "indexOf", params: [STRING, NUMBER], required: 1, defaults: [zero] };
    case "repeat":
      return { fn: "repeat", params: [NUMBER], required: 1, defaults: [] };
  }
  return undefined;
}

// Checks s.replace(...), s.match(...) and s.split(...) as calls of the static methods of ZelkString in
// src/prelude/regexp.ts, which take the string as their first argument. The module loader imports
// ZelkString into every module that mentions one of the methods.
function checkPatternMethod(
  cx: Cx,
  e: Expr & { kind: "Call" },
  callee: Expr & { kind: "Member" },
  obj: Checked,
  env: Env,
): Checked | undefined {
  const name = callee.name;
  if (name !== "replace" && name !== "match" && name !== "split") return undefined;
  const owner = lookup(cx, "ZelkString");
  if (owner === undefined || owner.k !== "class") return undefined;
  const head: TExpr[] = [obj.e];
  let method = name;
  let given = e.args;
  const first = e.args[0];
  if (name === "split") {
    if (first === undefined) {
      arityOk(cx, e.pos, 0, 1, 2);
      return errorResult();
    }
    const sep = checkExpr(cx, first, env, false);
    if (failed(sep)) return errorResult();
    if (sep.rep !== "str") method = "splitRegExp";
    const sepParam = owner.cls.statics.get(method)?.params[1];
    if (sepParam === undefined) return undefined;
    head.push(argTo(cx, first.pos, sep, sepParam.declared));
    given = e.args.slice(1);
  }
  const fn = owner.cls.statics.get(method);
  if (fn === undefined) return undefined;
  recordCall(cx, fn, e.pos);
  const skip = head.length;
  const args = checkCallArgs(cx, given, e.pos, env, fn.params.slice(skip), fn.required - skip, fn.rest);
  if (args === undefined) return errorResult();
  invalidateCall(cx, env, fn);
  return {
    e: { k: "call", fn: fn, args: head.concat(args) },
    ty: fn.ret === undefined ? NEVER : fn.ret,
    rep: repOfType(fn.ret),
  };
}

function checkArgs(
  cx: Cx,
  e: Expr & { kind: "Call" },
  env: Env,
  receiver: TExpr | undefined,
  params: Type[],
  required: number,
  defaults: TExpr[],
): TExpr[] | undefined {
  if (!arityOk(cx, e.pos, e.args.length, required, params.length)) return undefined;
  const out: TExpr[] = receiver === undefined ? [] : [receiver];
  let i = 0;
  for (const a of e.args) {
    const p = params[i] ?? NUMBER;
    const r = checkExpr(cx, a, env, false);
    const ok = failed(r) || (assignable(r.ty, p) && r.rep === repOfType(p));
    if (!ok && i >= required && assignable(r.ty, union(p, UNDEFINED))) {
      report(cx, a.pos, "passing a value that can be undefined to an optional parameter is not supported");
    } else if (!ok) {
      report(
        cx,
        a.pos,
        "Argument of type '" + typeToString(r.ty) + "' is not assignable to parameter of type '" +
          typeToString(p) + "'.",
      );
    }
    out.push(r.e);
    i += 1;
  }
  while (i < params.length) {
    const d = defaults[i - required];
    if (d !== undefined) out.push(d);
    i += 1;
  }
  return out;
}

function symFnResult(fn: SymFn, args: TExpr[]): Checked {
  return { e: { k: "symfn", fn: fn, args: args }, ty: SYMBOL, rep: symFnRep(fn) };
}

function strFnResult(fn: StrFn, args: TExpr[]): Checked {
  const rep = strFnRep(fn);
  const ty = rep === "f64" ? NUMBER : rep === "bool" ? BOOLEAN : STRING;
  return { e: { k: "strfn", fn: fn, args: args }, ty: ty, rep: rep };
}

function onlyArg(cx: Cx, e: Expr & { kind: "Call" }, method: string): Expr | undefined {
  if (e.args.length !== 1) {
    report(cx, e.pos, method + " is only supported with exactly one argument (got " + e.args.length + ")");
    return undefined;
  }
  return e.args[0];
}

function argTo(cx: Cx, pos: number, r: Checked, param: Type): TExpr {
  checkArgType(cx, pos, r, param);
  return coerceTo(r, param);
}

function elemArgTo(cx: Cx, pos: number, r: Checked, elem: Type): TExpr {
  checkArgType(cx, pos, r, elem);
  return coerce(r, elemValueRep(elemRepOfType(elem)));
}

function checkArgType(cx: Cx, pos: number, r: Checked, param: Type): void {
  if (!assignable(r.ty, param)) {
    report(
      cx,
      pos,
      "Argument of type '" + typeToString(r.ty) + "' is not assignable to parameter of type '" +
        typeToString(param) + "'." + invarianceNote(r.ty, param),
    );
  }
}

// `a.push(...b)` appends the elements of `b`, read with the array iterator (a hole reads as undefined), after `b`
// is evaluated as a whole, so `a.push(...a)` doubles `a` (ECMA-262 ArgumentListEvaluation, Array.prototype.push).
function checkPushSpread(
  cx: Cx,
  a: Expr & { kind: "Spread" },
  obj: Checked,
  elem: Type,
  env: Env,
): Checked {
  const arrTy = arrayOf(elem);
  const r = checkValue(cx, a.expr, env, arrTy);
  if (failed(r)) return errorResult();
  const from = arrayElem(r.ty);
  if (from === undefined) {
    report(
      cx,
      a.pos,
      "Spread syntax is only supported on arrays, but the type is '" + typeToString(widen(r.ty)) + "'.",
    );
    return errorResult();
  }
  // The elements of `b` are the arguments, so each is checked against the element type, as tsc checks a spread
  // against a rest parameter; the array itself is not, so a subtype array is accepted.
  if (!assignable(from, elem)) {
    report(
      cx,
      a.pos,
      "Argument of type '" + typeToString(from) + "' is not assignable to parameter of type '" +
        typeToString(elem) + "'." + invarianceNote(from, elem),
    );
    return errorResult();
  }
  const rep = elemRepOfType(elem);
  if (elemRepOfType(from) !== rep) {
    report(
      cx,
      a.pos,
      "Spreading an array of '" + typeToString(from) + "' into an array of '" + typeToString(elem) +
        "' is not supported (the elements have different representations).",
    );
    return errorResult();
  }
  let src = r.e;
  if (acceptsUndefined(from)) {
    const copy: TExpr = {
      k: "arrcopy",
      fn: "slice",
      elemType: typeToString(from),
      args: [src, { k: "num", v: 0 }, { k: "num", v: Infinity }],
    };
    src = { k: "arrfn", fn: "fillholes", elem: rep, args: [copy] };
  }
  invalidateProperty(cx, env, "length");
  invalidateMissingElements(cx, env);
  return { e: { k: "arrfn", fn: "pushall", elem: rep, args: [obj.e, src] }, ty: NUMBER, rep: "f64" };
}

function checkArrayMethod(
  cx: Cx,
  e: Expr & { kind: "Call" },
  callee: Expr & { kind: "Member" },
  obj: Checked,
  elem: Type,
  env: Env,
): Checked | undefined {
  const rep = elemRepOfType(elem);
  const name = callee.name;
  if (name === "includes") {
    if (rep !== "f64" && rep !== "str") {
      report(cx, callee.pos, "includes is only supported on arrays of numbers or strings");
      return errorResult();
    }
    const a = onlyArg(cx, e, "includes");
    if (a === undefined) return errorResult();
    const search = argTo(cx, a.pos, checkValue(cx, a, env, elem), elem);
    return { e: { k: "arrfn", fn: "includes", elem: rep, args: [obj.e, search] }, ty: BOOLEAN, rep: "bool" };
  }
  if (name === "pop") {
    const args = checkArgs(cx, e, env, obj.e, [], 0, []);
    if (args === undefined) return errorResult();
    invalidateProperty(cx, env, "length");
    invalidateElements(cx, env);
    const popped: TExpr = { k: "arrfn", fn: "pop", elem: rep, args: args };
    return { e: popped, ty: union(elem, UNDEFINED), rep: orUndefinedRep(rep) };
  }
  if (name === "forEach") return checkForEach(cx, e, obj, elem, env);
  if (name === "concat") {
    const arrTy = arrayOf(elem);
    const a = onlyArg(cx, e, "concat");
    if (a === undefined) return errorResult();
    const r = checkValue(cx, a, env, arrTy);
    if (!failed(r) && arrayElem(r.ty) === undefined) {
      report(cx, a.pos, "concat is only supported with an argument of an array type");
      return errorResult();
    }
    // concat copies the elements, so any array whose element type is elem, a tuple included, is an argument.
    const copied = arrayElem(r.ty);
    const other = copied !== undefined && typeEquals(copied, elem) ? r.e : argTo(cx, a.pos, r, arrTy);
    const copy: TExpr = { k: "arrcopy", fn: "concat", elemType: typeToString(elem), args: [obj.e, other] };
    return { e: copy, ty: arrTy, rep: "arr" };
  }
  if (name === "slice") {
    const defaults: TExpr[] = [{ k: "num", v: 0 }, { k: "num", v: Infinity }];
    const args = checkArgs(cx, e, env, obj.e, [NUMBER, NUMBER], 0, defaults);
    if (args === undefined) return errorResult();
    const copy: TExpr = { k: "arrcopy", fn: "slice", elemType: typeToString(elem), args: args };
    return { e: copy, ty: arrayOf(elem), rep: "arr" };
  }
  if (name === "fill") {
    const first = e.args[0];
    if (!arityOk(cx, e.pos, e.args.length, 1, 3) || first === undefined) return errorResult();
    const value = elemArgTo(cx, first.pos, checkValue(cx, first, env, elem), elem);
    const rest: Expr & { kind: "Call" } = {
      kind: "Call",
      callee: e.callee,
      typeArgs: undefined,
      args: e.args.slice(1),
      pos: e.pos,
    };
    const defaults: TExpr[] = [{ k: "num", v: 0 }, { k: "num", v: Infinity }];
    const range = checkArgs(cx, rest, env, undefined, [NUMBER, NUMBER], 0, defaults);
    if (range === undefined) return errorResult();
    invalidateElements(cx, env);
    return {
      e: { k: "arrfn", fn: "fill", elem: rep, args: [obj.e, value].concat(range) },
      ty: arrayOf(elem),
      rep: "arr",
    };
  }
  return undefined;
}

function checkForEach(cx: Cx, e: Expr & { kind: "Call" }, obj: Checked, elem: Type, env: Env): Checked {
  const a = onlyArg(cx, e, "forEach");
  if (a === undefined) return errorResult();
  const params: FnParam[] = [
    { name: "value", type: elem, optional: false },
    { name: "index", type: NUMBER, optional: false },
    { name: "array", type: obj.ty, optional: false },
  ];
  const expected: Type = [{ k: "fn", params: params, rest: false, ret: undefined }];
  const r = checkValue(cx, a, env, expected);
  if (failed(r)) return errorResult();
  const ft = onlyFn(r.ty);
  let ok = ft !== undefined && ft.params.length <= params.length;
  if (ft !== undefined) {
    for (let i = 0; i < ft.params.length; i++) {
      const p = ft.params[i];
      const q = params[i];
      if (p === undefined || q === undefined || !typeEquals(p.type, q.type)) ok = false;
    }
  }
  if (ft === undefined || !ok) {
    report(
      cx,
      a.pos,
      "Argument of type '" + typeToString(r.ty) + "' is not assignable to parameter of type '" +
        typeToString(expected) + "'.",
    );
    return errorResult();
  }
  invalidateAll(cx, env);
  return {
    e: { k: "foreach", elem: elemRepOfType(elem), arr: obj.e, f: r.e, type: ft },
    ty: NEVER,
    rep: "void",
  };
}

export function checkNewArray(
  cx: Cx,
  e: Expr & { kind: "New" },
  env: Env,
  expected: Type | undefined,
): Checked {
  let elem: Type | undefined = undefined;
  if (e.typeArgs !== undefined) {
    const arg = e.typeArgs[0];
    if (e.typeArgs.length !== 1 || arg === undefined) {
      report(cx, e.pos, "Expected 1 type arguments, but got " + e.typeArgs.length + ".");
      return errorResult();
    }
    elem = resolveType(cx, arg);
  } else if (expected !== undefined) {
    elem = arrayElem(expected);
  }
  if (elem === undefined) {
    report(
      cx,
      e.pos,
      "'new Array(length)' needs a type argument or an expected array type (without them, tsc gives it " +
        "the type 'any[]')",
    );
    return errorResult();
  }
  const a = e.args[0];
  if (a === undefined || e.args.length > 1) {
    report(cx, e.pos, "only 'new Array(length)' is supported");
    return errorResult();
  }
  const len = checkExpr(cx, a, env, false);
  if (failed(len)) return errorResult();
  if (!isNumberType(len.ty)) {
    report(cx, a.pos, "the length of 'new Array(length)' must be of type 'number'");
    return errorResult();
  }
  if (!acceptsUndefined(elem)) {
    report(
      cx,
      e.pos,
      "'new Array(length)' is only supported for element types that include undefined (it creates " +
        "holes, which read as undefined)",
    );
    return errorResult();
  }
  const holes: TExpr = { k: "newarr", elem: elemRepOfType(elem), len: len.e, elemType: typeToString(elem) };
  return { e: holes, ty: arrayOf(elem), rep: "arr" };
}

function checkMethodCall(
  cx: Cx,
  e: Expr & { kind: "Call" },
  callee: Expr & { kind: "Member" },
  env: Env,
): Checked {
  const ctor = cx.ctor;
  const given = ctor !== undefined && isThis(callee.object) && callableBeforeInit(cx, ctor, callee.name)
    ? checkObjectOf(cx, callee.object, env)
    : checkExpr(cx, callee.object, env, false);
  if (failed(given)) return errorResult();
  const obj = withConstraints(given);
  if (hasMember(obj.ty, "param") || (obj !== given && obj.rep === "obj")) {
    return checkPropCall(cx, e, callee, given, env);
  }
  if (reportReceiver(cx, obj, callee.pos)) return errorResult();
  const cls = classOf(cx, obj.ty);
  if (cls === undefined && e.typeArgs !== undefined) return rejectTypeArgs(cx, e);
  if (obj.rep === "map") return checkMapMethod(cx, e, callee, obj, env);
  if (obj.rep === "sym" && callee.name === "toString") {
    if (!arityOk(cx, e.pos, e.args.length, 0, 0)) return errorResult();
    return { e: { k: "tostr", e: obj.e }, ty: STRING, rep: "str" };
  }
  if (cls !== undefined) return checkClassMethodCall(cx, e, callee, obj, cls, env);
  if (obj.rep === "obj") return checkPropCall(cx, e, callee, obj, env);
  if (obj.rep === "str") {
    const r = checkPatternMethod(cx, e, callee, obj, env);
    if (r !== undefined) return r;
    const m = stringMethod(callee.name);
    if (m !== undefined) {
      const args = checkArgs(cx, e, env, obj.e, m.params, m.required, m.defaults);
      if (args === undefined) return errorResult();
      return strFnResult(m.fn, args);
    }
  }
  const elem = arrayElem(obj.ty);
  if (elem !== undefined && hasTuple(obj.ty) && ["push", "pop", "fill"].includes(callee.name)) {
    report(
      cx,
      callee.pos,
      "'" + callee.name + "' is not supported on a tuple (it changes the elements or the length, and zelk " +
        "keeps the type of each position of a tuple)",
    );
    return errorResult();
  }
  if (elem !== undefined && callee.name === "join") {
    if (repOfType(elem) !== "str") {
      report(cx, callee.pos, "join is only supported on arrays of strings");
      return errorResult();
    }
    const args = checkArgs(cx, e, env, obj.e, [STRING], 0, [{ k: "str", v: "," }]);
    if (args === undefined) return errorResult();
    return strFnResult("join", args);
  }
  if (elem !== undefined && callee.name === "push") {
    // `a.push(x, ...b)` is `a.push(...[x, ...b])`: every argument is evaluated before an element is appended.
    const one = e.args.length === 1 ? e.args[0] : undefined;
    const a: Expr = one ??
      { kind: "Spread", expr: { kind: "ArrayLit", elems: e.args, pos: e.pos }, pos: e.pos };
    if (a.kind === "Spread") return checkPushSpread(cx, a, obj, elem, env);
    const value = elemArgTo(cx, a.pos, checkValue(cx, a, env, elem), elem);
    invalidateProperty(cx, env, "length");
    invalidateMissingElements(cx, env);
    return {
      e: { k: "push", elem: elemRepOfType(elem), arr: obj.e, value: value },
      ty: NUMBER,
      rep: "f64",
    };
  }
  if (elem !== undefined) {
    const r = checkArrayMethod(cx, e, callee, obj, elem, env);
    if (r !== undefined) return r;
  }
  report(
    cx,
    callee.pos,
    "method '" + callee.name + "' is not supported on type '" + typeToString(widen(obj.ty)) + "'",
  );
  return errorResult();
}
