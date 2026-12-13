// Inlining of calls.
//
// A call of a small function is replaced with a copy of the function's body (TExpr "inline"). The C
// compiler inlines the same calls, but it cannot remove the allocations of the garbage collector in the
// copied bodies. With the body in the caller, the optimizer can tell within one function whether an
// allocated object or function value outlives the call.
//
// The bodies are expanded bottom-up: a body copied into a caller already has its own calls expanded. A
// call is not expanded when its callee is being expanded, which stops recursion.

import { FuncSym, LValue, Rep, repOf, repOfType, TExpr, TFunc, TProgram, TStmt, VarSym } from "../tir.ts";

// The largest number of expressions and statements in an expanded body that is copied into callers
const MAX_SIZE = 30;

interface Body {
  stmts: TStmt[];
  size: number;
  // The body creates a function value. Its C function would be emitted once per copy, so the body is not
  // copied.
  closure: boolean;
}

interface Ctx {
  // The functions and their expanded bodies, by C name
  funcs: Map<string, TFunc>;
  done: Map<string, Body>;
  // The functions whose bodies are being expanded
  active: Map<string, boolean>;
  nextVar: number;
}

// The state of one expansion or copy of a body
interface Copy {
  ctx: Ctx;
  // For a copy into a caller: the fresh variables that replace the variables of the body, by C name.
  // Undefined while a function's own body is expanded, which keeps its variables.
  vars: Map<string, VarSym> | undefined;
  // For a copy of a constructor's body: the copy of `this`, which a return statement without a value
  // returns
  self: VarSym | undefined;
  size: number;
  closure: boolean;
}

export function inline(prog: TProgram): void {
  const ctx: Ctx = { funcs: new Map(), done: new Map(), active: new Map(), nextVar: 0 };
  for (const f of prog.funcs) ctx.funcs.set(f.sym.cname, f);
  for (const f of prog.funcs) expanded(ctx, f);
  for (const f of prog.funcs) {
    const b = ctx.done.get(f.sym.cname);
    if (b !== undefined) f.body = b.stmts;
  }
  prog.main = mapStmts(newCopy(ctx, undefined), prog.main);
}

function newCopy(ctx: Ctx, vars: Map<string, VarSym> | undefined): Copy {
  return { ctx: ctx, vars: vars, self: undefined, size: 0, closure: false };
}

function expanded(ctx: Ctx, f: TFunc): Body {
  const known = ctx.done.get(f.sym.cname);
  if (known !== undefined) return known;
  ctx.active.set(f.sym.cname, true);
  const c = newCopy(ctx, undefined);
  const stmts = mapStmts(c, f.body);
  ctx.active.delete(f.sym.cname);
  const b: Body = { stmts: stmts, size: c.size, closure: c.closure };
  ctx.done.set(f.sym.cname, b);
  return b;
}

// The copy of the body of callee for a call with the given (already copied) arguments and result
// representation, or undefined when the call is not expanded. For a constructor, args[0] allocates the
// instance, which the copy returns.
function expand(c: Copy, callee: FuncSym, args: TExpr[], rep: Rep, ctor: boolean): TExpr | undefined {
  const ctx = c.ctx;
  const f = ctx.funcs.get(callee.cname);
  if (f === undefined || f.intrinsic !== undefined || ctx.active.has(callee.cname)) return undefined;
  const b = expanded(ctx, f);
  if (b.size > MAX_SIZE || b.closure || args.length < callee.params.length) return undefined;
  // A method that overrides another can declare parameters or a return type with other representations
  // than the method that the call names
  if (!ctor && repOfType(callee.ret) !== rep) return undefined;
  for (let i = 0; i < callee.params.length; i++) {
    const p = callee.params[i];
    const a = args[i];
    if (p === undefined || a === undefined || repOf(a) !== repOfType(p.declared)) return undefined;
  }
  const copy = newCopy(ctx, new Map());
  const params: VarSym[] = [];
  for (const p of callee.params) params.push(fresh(copy, p));
  if (ctor) copy.self = params[0];
  // A method that declares fewer parameters than the method that the call names ignores the remaining
  // arguments, which are still evaluated
  const body: TStmt[] = [];
  for (let i = callee.params.length; i < args.length; i++) {
    const a = args[i];
    if (a !== undefined) body.push({ k: "expr", e: a });
  }
  for (const s of mapStmts(copy, b.stmts)) body.push(s);
  const self = copy.self;
  if (self !== undefined) body.push({ k: "return", e: { k: "var", sym: self } });
  c.size += copy.size;
  return { k: "inline", params: params, args: args.slice(0, callee.params.length), body: body, rep: rep };
}

function fresh(c: Copy, s: VarSym): VarSym {
  const vars = c.vars;
  if (vars === undefined) return s;
  c.ctx.nextVar += 1;
  const v: VarSym = {
    id: s.id,
    name: s.name,
    declared: s.declared,
    isConst: s.isConst,
    isTopLevel: s.isTopLevel,
    ready: s.ready,
    cname: s.cname + "_i" + c.ctx.nextVar,
    declPos: s.declPos,
    alias: s.alias,
    keyName: s.keyName,
    global: s.global,
    cell: s.cell,
    forHead: s.forHead,
    uninit: s.uninit,
  };
  vars.set(s.cname, v);
  return v;
}

function varOf(c: Copy, s: VarSym): VarSym {
  const vars = c.vars;
  if (vars === undefined) return s;
  return vars.get(s.cname) ?? s;
}

function mapStmts(c: Copy, body: TStmt[]): TStmt[] {
  const out: TStmt[] = [];
  for (const s of body) out.push(mapStmt(c, s));
  return out;
}

function mapOptional(c: Copy, e: TExpr | undefined): TExpr | undefined {
  return e === undefined ? undefined : mapExpr(c, e);
}

function mapExprs(c: Copy, es: TExpr[]): TExpr[] {
  const out: TExpr[] = [];
  for (const e of es) out.push(mapExpr(c, e));
  return out;
}

function mapStmt(c: Copy, s: TStmt): TStmt {
  c.size += 1;
  switch (s.k) {
    case "decl": {
      const init = mapOptional(c, s.init);
      return { k: "decl", sym: fresh(c, s.sym), init: init };
    }
    case "expr":
      return { k: "expr", e: mapExpr(c, s.e) };
    case "if":
      return { k: "if", cond: mapExpr(c, s.cond), then: mapStmts(c, s.then), els: mapStmts(c, s.els) };
    case "while":
      return { k: "while", cond: mapExpr(c, s.cond), body: mapStmts(c, s.body) };
    case "dowhile":
      return { k: "dowhile", body: mapStmts(c, s.body), cond: mapExpr(c, s.cond) };
    case "for": {
      const init = mapStmts(c, s.init);
      const cond = mapOptional(c, s.cond);
      const update = mapOptional(c, s.update);
      return { k: "for", init: init, cond: cond, update: update, body: mapStmts(c, s.body) };
    }
    case "forof": {
      const iter = mapExpr(c, s.iter);
      return { k: "forof", sym: fresh(c, s.sym), iter: iter, body: mapStmts(c, s.body) };
    }
    case "mapforof": {
      const iter = mapExpr(c, s.iter);
      const key = s.key === undefined ? undefined : fresh(c, s.key);
      const value = s.value === undefined ? undefined : fresh(c, s.value);
      return { k: "mapforof", key: key, value: value, iter: iter, body: mapStmts(c, s.body) };
    }
    case "throw":
      return { k: "throw", message: mapOptional(c, s.message) };
    case "throwobj":
      return { k: "throwobj", e: mapExpr(c, s.e) };
    case "return": {
      const self = c.self;
      if (s.e === undefined && self !== undefined) return { k: "return", e: { k: "var", sym: self } };
      return { k: "return", e: mapOptional(c, s.e) };
    }
    case "break":
    case "continue":
      return s;
    case "block":
      return { k: "block", body: mapStmts(c, s.body) };
    case "switch": {
      const init = mapExpr(c, s.init);
      const sym = fresh(c, s.sym);
      const tests: (TExpr | undefined)[] = [];
      for (const t of s.tests) tests.push(mapOptional(c, t));
      const bodies: TStmt[][] = [];
      for (const b of s.bodies) bodies.push(mapStmts(c, b));
      return { k: "switch", sym: sym, init: init, tests: tests, bodies: bodies, exhaustive: s.exhaustive };
    }
  }
}

function mapLValue(c: Copy, lv: LValue): LValue {
  switch (lv.k) {
    case "var":
      return { k: "var", sym: varOf(c, lv.sym) };
    case "prop":
      return { k: "prop", obj: mapExpr(c, lv.obj), layout: lv.layout, name: lv.name, rep: lv.rep };
    case "elem": {
      const arr = mapExpr(c, lv.arr);
      return { k: "elem", elem: lv.elem, arr: arr, index: mapExpr(c, lv.index) };
    }
    case "arrlen":
      return { k: "arrlen", arr: mapExpr(c, lv.arr) };
  }
}

// The children of each node are copied in evaluation order, so that a variable is replaced after its
// declaration has been copied
function mapExpr(c: Copy, e: TExpr): TExpr {
  c.size += 1;
  switch (e.k) {
    case "num":
    case "bool":
    case "str":
    case "undef":
    case "null":
      return e;
    case "var":
      return { k: "var", sym: varOf(c, e.sym) };
    case "assign": {
      const target = mapLValue(c, e.target);
      return { k: "assign", target: target, value: mapExpr(c, e.value) };
    }
    case "compound": {
      const target = mapLValue(c, e.target);
      return { k: "compound", target: target, op: e.op, value: mapExpr(c, e.value) };
    }
    case "append": {
      const target = mapLValue(c, e.target);
      return { k: "append", target: target, value: mapExpr(c, e.value) };
    }
    case "update":
      return { k: "update", target: mapLValue(c, e.target), op: e.op, prefix: e.prefix };
    case "neg":
      return { k: "neg", e: mapExpr(c, e.e) };
    case "bitnot":
      return { k: "bitnot", e: mapExpr(c, e.e) };
    case "not":
      return { k: "not", e: mapExpr(c, e.e) };
    case "arith": {
      const l = mapExpr(c, e.l);
      return { k: "arith", op: e.op, l: l, r: mapExpr(c, e.r) };
    }
    case "cmp": {
      const l = mapExpr(c, e.l);
      return { k: "cmp", op: e.op, l: l, r: mapExpr(c, e.r), rep: e.rep };
    }
    case "isundef":
      return { k: "isundef", e: mapExpr(c, e.e) };
    case "isnull":
      return { k: "isnull", e: mapExpr(c, e.e) };
    case "truthy":
      return { k: "truthy", e: mapExpr(c, e.e), kinds: e.kinds };
    case "logical": {
      const l = mapExpr(c, e.l);
      return { k: "logical", op: e.op, l: l, r: mapExpr(c, e.r), rep: e.rep, kinds: e.kinds };
    }
    case "seq": {
      const first = mapExpr(c, e.first);
      return { k: "seq", first: first, then: mapExpr(c, e.then) };
    }
    case "box":
      return { k: "box", e: mapExpr(c, e.e) };
    case "unbox":
      return { k: "unbox", rep: e.rep, e: mapExpr(c, e.e) };
    case "coalesce": {
      const l = mapExpr(c, e.l);
      return { k: "coalesce", l: l, r: mapExpr(c, e.r), rep: e.rep };
    }
    case "typeof":
      return { k: "typeof", e: mapExpr(c, e.e) };
    case "typeis":
      return { k: "typeis", e: mapExpr(c, e.e), name: e.name };
    case "cast":
      return {
        k: "cast",
        e: mapExpr(c, e.e),
        tags: e.tags,
        arrType: e.arrType,
        cls: e.cls,
        target: e.target,
      };
    case "tostr":
      return { k: "tostr", e: mapExpr(c, e.e) };
    case "concat": {
      const l = mapExpr(c, e.l);
      return { k: "concat", l: l, r: mapExpr(c, e.r) };
    }
    case "strlen":
      return { k: "strlen", e: mapExpr(c, e.e) };
    case "strfn":
      return { k: "strfn", fn: e.fn, args: mapExprs(c, e.args) };
    case "arrlit":
      return { k: "arrlit", elem: e.elem, elemType: e.elemType, elems: mapExprs(c, e.elems) };
    case "newarr":
      return { k: "newarr", elem: e.elem, len: mapExpr(c, e.len), elemType: e.elemType };
    case "arrlen":
      return { k: "arrlen", e: mapExpr(c, e.e) };
    case "index": {
      const arr = mapExpr(c, e.arr);
      return { k: "index", elem: e.elem, arr: arr, index: mapExpr(c, e.index), checked: e.checked };
    }
    case "push": {
      const arr = mapExpr(c, e.arr);
      return { k: "push", elem: e.elem, arr: arr, value: mapExpr(c, e.value) };
    }
    case "arrfn":
      return { k: "arrfn", fn: e.fn, elem: e.elem, args: mapExprs(c, e.args) };
    case "objlit": {
      const inits: { field: number; value: TExpr }[] = [];
      for (const x of e.inits) inits.push({ field: x.field, value: mapExpr(c, x.value) });
      return { k: "objlit", layout: e.layout, inits: inits, stack: e.stack };
    }
    case "new": {
      const args = mapExprs(c, e.args);
      const init = e.init;
      if (init !== undefined && c.vars === undefined) {
        const withSelf: TExpr[] = [{ k: "new", layout: e.layout, init: undefined, args: [], stack: false }];
        const x = expand(c, init, withSelf.concat(args), "obj", true);
        if (x !== undefined) return x;
      }
      return { k: "new", layout: e.layout, init: init, args: args, stack: e.stack };
    }
    case "prop":
      return { k: "prop", obj: mapExpr(c, e.obj), layout: e.layout, name: e.name, rep: e.rep };
    case "mapfn":
      return { k: "mapfn", fn: e.fn, args: mapExprs(c, e.args), stringKeys: e.stringKeys };
    case "cond": {
      const cond = mapExpr(c, e.cond);
      const then = mapExpr(c, e.then);
      return { k: "cond", cond: cond, then: then, els: mapExpr(c, e.els), rep: e.rep };
    }
    case "and": {
      const l = mapExpr(c, e.l);
      return { k: "and", l: l, r: mapExpr(c, e.r) };
    }
    case "or": {
      const l = mapExpr(c, e.l);
      return { k: "or", l: l, r: mapExpr(c, e.r) };
    }
    case "call": {
      const args = mapExprs(c, e.args);
      if (c.vars === undefined) {
        const x = expand(c, e.fn, args, repOf(e), false);
        if (x !== undefined) return x;
      }
      return { k: "call", fn: e.fn, args: args };
    }
    case "method": {
      const args = mapExprs(c, e.args);
      const direct = e.direct;
      if (direct !== undefined && c.vars === undefined) {
        const x = expand(c, direct, args, repOf(e), false);
        if (x !== undefined) return x;
      }
      return {
        k: "method",
        fn: e.fn,
        args: args,
        cls: e.cls,
        possibleCallees: e.possibleCallees,
        direct: direct,
      };
    }
    case "closure":
      c.closure = true;
      return { k: "closure", fn: e.fn, caps: mapExprs(c, e.caps), body: mapStmts(c, e.body), stack: e.stack };
    case "fcall": {
      const f = mapExpr(c, e.f);
      return { k: "fcall", f: f, type: e.type, args: mapExprs(c, e.args) };
    }
    case "foreach": {
      const arr = mapExpr(c, e.arr);
      return { k: "foreach", elem: e.elem, arr: arr, f: mapExpr(c, e.f), type: e.type };
    }
    case "inline": {
      const args = mapExprs(c, e.args);
      const params: VarSym[] = [];
      for (const p of e.params) params.push(fresh(c, p));
      // The return statements of a nested body return from that body, not from a constructor
      const self = c.self;
      c.self = undefined;
      const body = mapStmts(c, e.body);
      c.self = self;
      return { k: "inline", params: params, args: args, body: body, rep: e.rep };
    }
    case "log":
      return { k: "log", args: mapExprs(c, e.args) };
    case "math":
      return { k: "math", fn: e.fn, args: mapExprs(c, e.args) };
  }
}
