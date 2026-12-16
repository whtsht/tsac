import { Expr, TypeNode } from "../ast.ts";
import { FnMember, FuncSym, repOfType, TExpr, TStmt, VarSym } from "../tir.ts";
import {
  assignable,
  FnParam,
  hasMember,
  removeNullish,
  Type,
  typeEquals,
  typeToString,
  UNDEFINED,
  union,
  UNKNOWN,
  widen,
} from "../types.ts";
import {
  arityOk,
  Binding,
  Checked,
  ClosureCtx,
  coerce,
  coerceTo,
  Cx,
  Env,
  errorResult,
  failed,
  NEVER,
  report,
  Scope,
} from "./context.ts";
import { assignedKeys, invalidateAll, newEnv, varType } from "./env.ts";
import { packRest, spreadTuples } from "./call.ts";
import { checkExpr, checkValue } from "./expr.ts";
import { checkThis } from "./class.ts";
import { isConstantSym, newVarSym, predeclare } from "./names.ts";
import { checkAssignable, checkRestType, invarianceNote, resolveType } from "./resolve.ts";
import { bindDefaults, checkFunctionEnd, checkStmt, declareNestedFunctions } from "./stmt.ts";

export function onlyFn(t: Type): FnMember | undefined {
  const only = t[0];
  if (t.length !== 1 || only === undefined || only.k !== "fn") return undefined;
  return only;
}

function expectedFn(t: Type | undefined): FnMember | undefined {
  if (t === undefined) return undefined;
  let found: FnMember | undefined = undefined;
  for (const m of t) {
    if (m.k !== "fn") continue;
    if (found !== undefined) return undefined;
    found = m;
  }
  return found;
}

function isVoidNode(t: TypeNode): boolean {
  return t.kind === "TPrim" && t.name === "void";
}

export function checkArrow(
  cx: Cx,
  e: Expr & { kind: "Arrow" },
  env: Env,
  expected: Type | undefined,
): Checked {
  const context = expectedFn(expected);
  const params: FnParam[] = [];
  const syms: VarSym[] = [];
  const seen: string[] = [];
  let matches = context !== undefined && e.params.length <= context.params.length;
  const contextRest = context !== undefined && context.rest ? context.params.length - 1 : -1;
  let rest = false;
  for (let i = 0; i < e.params.length; i++) {
    const p = e.params[i];
    if (p === undefined) break;
    if (seen.includes(p.name)) report(cx, p.pos, "Duplicate identifier '" + p.name + "'.");
    seen.push(p.name);
    const given = context === undefined ? undefined : context.params[i];
    let ty: Type = UNKNOWN;
    if (p.type !== undefined) {
      ty = resolveType(cx, p.type);
      if (p.rest) checkRestType(cx, ty, p.pos);
      if (p.optional || p.init !== undefined) ty = union(ty, UNDEFINED);
    } else if (given !== undefined) {
      ty = p.optional ? union(given.type, UNDEFINED) : given.type;
    } else if (p.init !== undefined) {
      report(cx, p.pos, "parameter '" + p.name + "' needs a type annotation or an expected function type");
    } else {
      report(cx, p.pos, "Parameter '" + p.name + "' implicitly has an 'any' type.");
    }
    if (given === undefined || !typeEquals(ty, given.type) || p.rest !== (i === contextRest)) matches = false;
    params.push({ name: p.name, type: ty, optional: p.optional || p.rest || p.init !== undefined });
    if (!p.optional && !p.rest && p.init === undefined) {
      for (const q of params) q.optional = false;
    }
    rest = p.rest;
    const sym = newVarSym(cx, p.name, false, false, p.pos);
    sym.declared = ty;
    sym.ready = true;
    syms.push(sym);
  }
  if (context !== undefined && matches) {
    for (let i = 0; i < params.length; i++) {
      const p = params[i];
      const given = context.params[i];
      if (p !== undefined && given !== undefined) p.optional = given.optional;
    }
    for (let i = e.params.length; i < context.params.length; i++) {
      const p = context.params[i];
      if (p === undefined) break;
      params.push(p);
      const sym = newVarSym(cx, "unused" + i, false, false, e.pos);
      sym.declared = p.type;
      sym.ready = true;
      syms.push(sym);
    }
    rest = context.rest;
  }
  let ret: Type | undefined = undefined;
  let inferred = false;
  let untyped = false;
  const annotation = e.ret;
  if (annotation !== undefined) {
    if (!isVoidNode(annotation)) ret = resolveType(cx, annotation);
  } else if (context !== undefined) {
    ret = context.ret;
  } else if (e.body !== undefined && e.expr === undefined) {
    report(
      cx,
      e.pos,
      "an arrow function with a block body needs a return type annotation or an expected function type",
    );
    untyped = true;
  } else {
    inferred = true;
  }
  const n = cx.arrows;
  cx.arrows += 1;
  const fn: FuncSym = {
    name: "(arrow function)",
    params: syms,
    required: requiredCount(params),
    rest: rest,
    overloads: [],
    ret: ret,
    cname: "arrow" + n,
    vslot: undefined,
    typeParams: [],
    env: [],
  };
  const scope: Scope = { names: new Map(), parent: cx.scope };
  for (let i = 0; i < e.params.length; i++) {
    const sym = syms[i];
    if (sym !== undefined) scope.names.set(sym.name, { k: "var", sym: sym });
  }
  const ctx: ClosureCtx = { scope: scope, env: env, ctor: cx.ctor, pos: e.pos, caps: [], values: [] };
  const saved = { scope: cx.scope, ret: cx.ret, loops: cx.loops, ctor: cx.ctor };
  cx.closures.push(ctx);
  cx.scope = scope;
  cx.ret = ret;
  cx.loops = [];
  cx.ctor = undefined;
  const body: TStmt[] = [];
  let inner = newEnv();
  assignedKeys(env, inner);
  const inits: (Expr | undefined)[] = [];
  for (const p of e.params) inits.push(p.init);
  inner = bindDefaults(cx, syms, inits, inner, body);
  const stmts = e.body;
  const value = e.expr;
  if (stmts !== undefined) {
    if (untyped) cx.dry += 1;
    predeclare(cx, scope, stmts, false);
    declareNestedFunctions(cx, stmts, body);
    for (const s of stmts) inner = checkStmt(cx, s, inner, body);
    if (value === undefined) checkFunctionEnd(cx, inner, stmts, ret, e.pos, body);
    if (untyped) cx.dry -= 1;
  }
  if (value !== undefined && ret !== undefined) {
    const r = checkValue(cx, value, inner, ret);
    checkAssignable(cx, value.pos, r.ty, ret);
    body.push({ k: "return", e: coerceTo(r, ret) });
  } else if (value !== undefined) {
    const r = checkExpr(cx, value, inner, true);
    if (inferred && r.rep !== "void") {
      ret = widen(r.ty);
      body.push({ k: "return", e: coerceTo(r, ret) });
    } else {
      body.push({ k: "expr", e: r.e });
    }
  }
  cx.closures.pop();
  cx.scope = saved.scope;
  cx.ret = saved.ret;
  cx.loops = saved.loops;
  cx.ctor = saved.ctor;
  fn.ret = ret;
  fn.env = ctx.caps;
  if (untyped) return errorResult();
  return {
    e: { k: "closure", fn: fn, caps: ctx.values, body: body, stack: false },
    ty: [{ k: "fn", params: params, rest: rest, ret: ret }],
    rep: "fn",
  };
}

function requiredCount(params: FnParam[]): number {
  let n = 0;
  for (const p of params) {
    if (p.optional) break;
    n += 1;
  }
  return n;
}

export function captureVar(cx: Cx, b: Binding & { k: "var" }, crossed: number): Binding {
  let sym = b.sym;
  if (sym.isTopLevel || !sym.ready) return b;
  const constant = isCopied(cx, sym);
  if (!constant && sym.forHead) return b;
  if (!constant) sym.cell = true;
  for (let i = cx.closures.length - crossed; i < cx.closures.length; i++) {
    const c = cx.closures[i];
    if (c === undefined) continue;
    if (constant) {
      sym = captureInto(cx, c, sym);
    } else {
      c.caps.push(sym);
      c.values.push({ k: "var", sym: sym });
      c.scope.names.set(sym.name, { k: "var", sym: sym });
    }
  }
  return { k: "var", sym: sym };
}

function isCopied(cx: Cx, sym: VarSym): boolean {
  return isConstantSym(cx, sym) && !sym.uninit;
}

function captureInto(cx: Cx, c: ClosureCtx, sym: VarSym): VarSym {
  if (sym.name === "this" && c.ctor !== undefined) {
    const ctor = cx.ctor;
    cx.ctor = c.ctor;
    checkThis(cx, c.env, c.pos);
    cx.ctor = ctor;
  }
  let ty = varType(c.env, sym);
  if (ty.length === 0) ty = sym.declared;
  const declRep = repOfType(sym.declared);
  const rep = repOfType(ty);
  const read: TExpr = { k: "var", sym: sym };
  c.values.push(coerce({ e: read, ty: ty, rep: declRep }, rep));
  const copy = newVarSym(cx, sym.name, sym.isConst, false, sym.declPos);
  copy.declared = ty;
  copy.ready = true;
  copy.keyName = sym.keyName;
  c.caps.push(copy);
  c.scope.names.set(sym.name, { k: "var", sym: copy });
  return copy;
}

export function uncapturedMessage(cx: Cx, sym: VarSym, crossed: number, text: string): string | undefined {
  if (crossed === 0) return undefined;
  if (!sym.ready) {
    return "an arrow function cannot reference '" + text + "' before its declaration has run (not supported)";
  }
  if (sym.forHead && !isCopied(cx, sym)) {
    return "arrow functions cannot capture the 'let' variable of a 'for' statement that is assigned after " +
      "its declaration ('" + text + "'); JavaScript copies it for each iteration, which zelk does not " +
      "support yet";
  }
  return undefined;
}

function invokeError(t: Type): string | undefined {
  const isNull = hasMember(t, "null");
  const isUndef = hasMember(t, "undef");
  if (isNull && isUndef) return "Cannot invoke an object which is possibly 'null' or 'undefined'.";
  if (isNull) return "Cannot invoke an object which is possibly 'null'.";
  if (isUndef) return "Cannot invoke an object which is possibly 'undefined'.";
  return undefined;
}

export function checkFnCall(cx: Cx, f: Checked, given: Expr[], pos: number, env: Env): Checked {
  const ft = onlyFn(removeNullish(f.ty));
  if (ft === undefined) {
    report(cx, pos, "This expression is not callable.");
    return errorResult();
  }
  const nullish = invokeError(f.ty);
  if (nullish !== undefined) {
    report(cx, pos, nullish);
    return errorResult();
  }
  const required = requiredCount(ft.params);
  const n = ft.params.length;
  const spread = spreadTuples(cx, given, env, (i) => ft.params[i]?.type, ft.rest ? n - 1 : n);
  const args = spread !== undefined && ft.rest ? packRest(cx, spread, n, required, pos) : spread;
  if (args === undefined || !arityOk(cx, pos, args.length, required, ft.params.length)) return errorResult();
  const out: TExpr[] = [];
  for (let i = 0; i < ft.params.length; i++) {
    const a = args[i];
    const p = ft.params[i];
    if (p === undefined) break;
    if (a === undefined) {
      out.push(coerceTo({ e: { k: "undef" }, ty: UNDEFINED, rep: "val" }, p.type));
      continue;
    }
    const r = checkValue(cx, a, env, p.type);
    if (!failed(r) && !assignable(r.ty, p.type)) {
      report(
        cx,
        a.pos,
        "Argument of type '" + typeToString(r.ty) + "' is not assignable to parameter of type '" +
          typeToString(p.type) + "'." + invarianceNote(r.ty, p.type),
      );
    }
    out.push(coerceTo(r, p.type));
  }
  invalidateAll(cx, env);
  const ret = ft.ret;
  return {
    e: { k: "fcall", f: f.e, type: ft, args: out },
    ty: ret === undefined ? NEVER : ret,
    rep: repOfType(ret),
  };
}
