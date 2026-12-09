// Arrow functions: their checking, the capture of variables, and calls of function values.
//
// An arrow function becomes a C function and a function value that holds the captured values. A variable
// whose value does not change after its declaration (a const, or a parameter or let variable that is never
// assigned after it) is captured by copying its value when the function value is created. The copy has
// the type that the variable has there, so the narrowings there apply in the body. Another variable is
// stored in a cell (VarSym.cell), and the function value holds the cell. The narrowings where the
// function value is created need not hold when it is called, so the body starts with the declared type of
// such a variable. Top-level variables are not captured; the body reads the C globals, starting with their
// declared types.
//
// A call can run an arrow function that assigns variables declared outside of it, so the narrowings of
// these variables are discarded at the calls that can run an arrow function (see invalidateAll and
// invalidateCall).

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
  UNKNOWN,
  widen,
} from "../types.ts";
import {
  Binding,
  Checked,
  ClosureCtx,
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
import { checkExpr, checkValue } from "./expr.ts";
import { checkThis } from "./class.ts";
import { isConstantSym, newVarSym, predeclare } from "./names.ts";
import { invarianceNote, resolveType } from "./resolve.ts";
import { checkFunctionEnd, checkStmt } from "./stmt.ts";

// The function type of t when t has exactly one member and it is a function type
export function onlyFn(t: Type): FnMember | undefined {
  const only = t[0];
  if (t.length !== 1 || only === undefined || only.k !== "fn") return undefined;
  return only;
}

// The function type among the members of an expected type, when there is exactly one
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

// An arrow function whose value goes to a location of type expected. As in tsc, a function type in the
// expected type gives the types of the parameters without annotations and the return type. When the
// parameters have the types of the expected function type, the function gets that type, also when it
// declares fewer parameters: its C function takes the others and ignores them.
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
  for (let i = 0; i < e.params.length; i++) {
    const p = e.params[i];
    if (p === undefined) break;
    if (seen.includes(p.name)) report(cx, p.pos, "Duplicate identifier '" + p.name + "'.");
    seen.push(p.name);
    const given = context === undefined ? undefined : context.params[i];
    let ty: Type = UNKNOWN;
    if (p.type !== undefined) ty = resolveType(cx, p.type);
    else if (given !== undefined) ty = given.type;
    else report(cx, p.pos, "Parameter '" + p.name + "' implicitly has an 'any' type.");
    if (given === undefined || !typeEquals(ty, given.type)) matches = false;
    params.push({ name: p.name, type: ty });
    const sym = newVarSym(cx, p.name, false, false, p.pos);
    sym.declared = ty;
    sym.ready = true;
    syms.push(sym);
  }
  if (context !== undefined && matches) {
    for (let i = e.params.length; i < context.params.length; i++) {
      const p = context.params[i];
      if (p === undefined) break;
      params.push(p);
      const sym = newVarSym(cx, "unused" + i, false, false, e.pos);
      sym.declared = p.type;
      sym.ready = true;
      syms.push(sym);
    }
  }
  // The return type is undefined for void; inferred tells whether it comes from the expression body
  let ret: Type | undefined = undefined;
  let inferred = false;
  // Without a return type, the diagnostics of the return statements would follow from the reported error
  let untyped = false;
  const annotation = e.ret;
  if (annotation !== undefined) {
    if (!isVoidNode(annotation)) ret = resolveType(cx, annotation);
  } else if (context !== undefined) {
    ret = context.ret;
  } else if (e.body !== undefined) {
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
    required: syms.length,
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
  // A variable that is definitely assigned where the function is created stays assigned when it is called
  let inner = newEnv();
  assignedKeys(env, inner);
  const stmts = e.body;
  const value = e.expr;
  if (stmts !== undefined) {
    if (untyped) cx.dry += 1;
    predeclare(cx, scope, stmts, false);
    for (const s of stmts) inner = checkStmt(cx, s, inner, body);
    checkFunctionEnd(cx, inner, stmts, ret, e.pos, body);
    if (untyped) cx.dry -= 1;
  } else if (value !== undefined && ret !== undefined && !inferred) {
    const r = checkValue(cx, value, inner, ret);
    if (!failed(r) && !assignable(r.ty, ret)) {
      report(
        cx,
        value.pos,
        "Type '" + typeToString(r.ty) + "' is not assignable to type '" + typeToString(ret) + "'." +
          invarianceNote(r.ty, ret),
      );
    }
    body.push({ k: "return", e: coerceTo(r, ret) });
  } else if (value !== undefined) {
    // With the return type void, the value of the expression is discarded
    const r = checkExpr(cx, value, inner, true);
    if (inferred && r.rep !== "void") {
      // tsc widens the literal types of the inferred return type of a function without an expected type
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
    e: { k: "closure", fn: fn, caps: ctx.values, body: body },
    ty: [{ k: "fn", params: params, ret: ret }],
    rep: "fn",
  };
}

// The binding b of a variable found by lookup after it left the scopes of the innermost `crossed` arrow
// functions. A variable that can be captured is captured by each of these functions, from the outermost
// one in; the variable that holds the captured value is added to the scope of the function's parameters,
// where later lookups find it. Other variables keep their binding, and checkBinding or writableVar reports
// the reference.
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

// Whether an arrow function captures sym by copying its value. A variable declared without an initializer
// is shared instead, so that the body sees whether it is assigned (see checkArrow).
function isCopied(cx: Cx, sym: VarSym): boolean {
  return isConstantSym(cx, sym) && !sym.uninit;
}

function captureInto(cx: Cx, c: ClosureCtx, sym: VarSym): VarSym {
  // In a constructor, the function can be called after the constructor returns, so capturing `this`
  // lets other code see the instance
  if (sym.name === "this" && c.ctor !== undefined) {
    const ctor = cx.ctor;
    cx.ctor = c.ctor;
    checkThis(cx, c.env, c.pos);
    cx.ctor = ctor;
  }
  let ty = varType(c.env, sym);
  // A variable narrowed to never is captured only in unreachable code
  if (ty.length === 0) ty = sym.declared;
  const declRep = repOfType(sym.declared);
  const rep = repOfType(ty);
  const read: TExpr = { k: "var", sym: sym };
  c.values.push(declRep === "val" && rep !== "val" ? { k: "unbox", rep: rep, e: read } : read);
  const copy = newVarSym(cx, sym.name, sym.isConst, false, sym.declPos);
  copy.declared = ty;
  copy.ready = true;
  copy.keyName = sym.keyName;
  c.caps.push(copy);
  c.scope.names.set(sym.name, { k: "var", sym: copy });
  return copy;
}

// The message for a reference from an arrow function to a variable declared outside of it that tsac does
// not support, or undefined when the reference is supported or the variable is not declared outside of an
// arrow function around the reference
export function uncapturedMessage(cx: Cx, sym: VarSym, crossed: number, text: string): string | undefined {
  if (crossed === 0) return undefined;
  // The body is checked where the function is created, so a variable whose declaration runs later is not
  // ready even when the function is called after it
  if (!sym.ready) {
    return "an arrow function cannot reference '" + text + "' before its declaration has run (not supported)";
  }
  if (sym.forHead && !isCopied(cx, sym)) {
    return "arrow functions cannot capture the 'let' variable of a 'for' statement that is assigned after " +
      "its declaration ('" + text + "'); JavaScript copies it for each iteration, which tsac does not " +
      "support yet";
  }
  return undefined;
}

// tsc's message for a call of a value whose type is a function type and undefined or null
function invokeError(t: Type): string | undefined {
  const isNull = hasMember(t, "null");
  const isUndef = hasMember(t, "undef");
  if (isNull && isUndef) return "Cannot invoke an object which is possibly 'null' or 'undefined'.";
  if (isNull) return "Cannot invoke an object which is possibly 'null'.";
  if (isUndef) return "Cannot invoke an object which is possibly 'undefined'.";
  return undefined;
}

// A call of the function value f with the arguments args; f is checked, and its type is a function type
export function checkFnCall(cx: Cx, f: Checked, args: Expr[], pos: number, env: Env): Checked {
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
  if (args.length !== ft.params.length) {
    report(cx, pos, "Expected " + ft.params.length + " arguments, but got " + args.length + ".");
    return errorResult();
  }
  const out: TExpr[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const p = ft.params[i];
    if (a === undefined || p === undefined) break;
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
