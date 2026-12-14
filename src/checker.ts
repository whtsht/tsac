import { ClassDecl, FuncDecl, Stmt } from "./ast.ts";
import { Diag } from "./diag.ts";
import { evaluationOrder, Module } from "./modules.ts";
import { FuncSym, TFunc, TProgram, TStmt, VarSym } from "./tir.ts";
import { Type } from "./types.ts";
import { Cx, ModuleScope, report, Scope, TopCall, Writes } from "./checker/context.ts";
import { recordInstanceClasses, reportCovariantUses } from "./checker/variance.ts";
import { addWrites, newEnv, sameWrites, summarizeWrites } from "./checker/env.ts";
import { declares, declaresAny, predeclare } from "./checker/names.ts";
import {
  baseDeclared,
  checkBaseEscape,
  checkCtorEnd,
  checkNoCtor,
  checkSuperCall,
  declareClass,
  newFuncSym,
  superCallOf,
} from "./checker/class.ts";
import {
  checkConstraints,
  declareTypeParams,
  registerTypes,
  rejectGenerics,
  resolveTypes,
  typeParamScope,
} from "./checker/resolve.ts";
import { checkIntrinsic } from "./checker/intrinsics.ts";
import { checkFunctionEnd, checkStmt } from "./checker/stmt.ts";

function declareFunction(cx: Cx, top: Scope, f: FuncDecl, cname: string): void {
  if (top.names.has(f.name)) {
    report(cx, f.pos, "Duplicate identifier '" + f.name + "'.");
    return;
  }
  const typeParams = declareTypeParams(cx, f.typeParams, new Map());
  const fn = newFuncSym(cx, f.name, f.params, f.ret, cname, undefined, f.pos);
  cx.typeParams = new Map();
  fn.typeParams = typeParams;
  if (typeParams.length > 0) {
    cx.generics.set(cname, {
      params: f.params,
      ret: f.ret,
      body: f.body,
      pos: f.pos,
      bindings: new Map(),
      mod: cx.mod,
      self: undefined,
    });
  }
  top.names.set(f.name, { k: "func", fn: fn });
}

function checkFunctionBody(cx: Cx, top: Scope, f: FuncDecl, dir: string): TFunc | undefined {
  const b = top.names.get(f.name);
  if (b === undefined || b.k !== "func") return undefined;
  const fn = b.fn;
  const keys = f.intrinsic;
  if (keys !== undefined) return { sym: fn, body: [], intrinsic: checkIntrinsic(cx, f, keys, fn, dir) };
  return checkBody(cx, top, fn, f.body, f.pos, typeParamScope(fn.typeParams));
}

function checkClassBodies(cx: Cx, top: Scope, c: ClassDecl, funcs: TFunc[]): void {
  const b = top.names.get(c.name);
  if (b === undefined || b.k !== "class" || b.cls.decl !== c) return;
  const cls = b.cls;
  checkBaseEscape(cx, cls);
  const ctor = c.ctor;
  const init = cls.ctor;
  const out: TFunc[] = [];
  if (ctor === undefined || init === undefined) checkNoCtor(cx, cls);
  else {
    cx.ctor = cls;
    out.push(checkBody(cx, top, init, ctor.body, ctor.pos, typeParamScope(cls.typeParams)));
    cx.ctor = undefined;
  }
  for (const m of c.methods) {
    const fn = cls.methods.get(m.name);
    if (fn !== undefined) {
      out.push(checkBody(cx, top, fn, m.body, m.pos, typeParamScope(cls.typeParams.concat(fn.typeParams))));
    }
  }
  for (const f of out) {
    if (cls.typeParams.length === 0 && f.sym.typeParams.length === 0) funcs.push(f);
  }
  for (const m of c.statics) {
    const fn = cls.statics.get(m.name);
    if (fn === undefined) continue;
    const f = checkBody(cx, top, fn, m.body, m.pos, typeParamScope(fn.typeParams));
    if (fn.typeParams.length === 0) funcs.push(f);
  }
}

function checkInstanceBodies(cx: Cx, funcs: TFunc[]): void {
  for (let i = 0; i < cx.instanceBodies.length; i++) {
    const w = cx.instanceBodies[i];
    if (w === undefined) break;
    enter(cx, w.mod);
    cx.ctor = w.ctor;
    cx.instance = w.name;
    const f = checkBody(cx, w.mod.top, w.fn, w.body, w.pos, w.bindings);
    f.body = w.checks.concat(f.body);
    funcs.push(f);
    cx.ctor = undefined;
    cx.instance = undefined;
  }
}

function checkBody(
  cx: Cx,
  top: Scope,
  fn: FuncSym,
  stmts: Stmt[],
  pos: number,
  typeParams: Map<string, Type>,
): TFunc {
  const scope: Scope = { names: new Map(), parent: top };
  for (const p of fn.params) scope.names.set(p.name, { k: "var", sym: p });
  cx.scope = scope;
  cx.func = fn.cname;
  cx.exactThis = fn.vslot !== undefined || cx.ctor !== undefined;
  cx.ret = fn.ret;
  cx.typeParams = typeParams;
  predeclare(cx, scope, stmts, false);
  const body: TStmt[] = [];
  let env = newEnv();
  let supers = 0;
  for (const s of stmts) {
    const call = cx.ctor === undefined ? undefined : superCallOf(s);
    if (call === undefined) {
      env = checkStmt(cx, s, env, body);
      continue;
    }
    supers += 1;
    const e = checkSuperCall(cx, call, env);
    if (e !== undefined) body.push({ k: "expr", e: e });
  }
  const c = cx.ctor;
  if (c !== undefined && c.decl.base !== undefined && supers === 0) {
    report(cx, pos, "Constructors for derived classes must contain a 'super' call.");
  }
  checkCtorEnd(cx, env, undefined);
  checkFunctionEnd(cx, env, stmts, fn.ret, pos, body);
  cx.scope = top;
  cx.func = undefined;
  cx.ret = undefined;
  cx.typeParams = new Map();
  return { sym: fn, body: body, intrinsic: undefined };
}

export function check(modules: Module[], diags: Diag[]): TProgram {
  const all: boolean[][] = [];
  for (const m of modules) {
    const row: boolean[] = [];
    for (let j = 0; j < m.prog.imports.length; j++) row.push(true);
    all.push(row);
  }
  const assigned = new Map<string, boolean>();
  const closureAssigned = new Map<string, boolean>();
  const allOrder = evaluationOrder(modules, all);
  const writes = new Map<string, Writes>();
  const calls = new Map<string, Map<string, boolean>>();
  const firstPass = checkProgram(
    modules,
    allOrder,
    allOrder.length,
    [],
    assigned,
    closureAssigned,
    undefined,
    1,
  );
  addPass(firstPass, writes, calls);
  const first = firstPass.scopes;
  const kept: boolean[][] = [];
  for (let i = 0; i < modules.length; i++) {
    const m = modules[i];
    const scope = first[i];
    const row: boolean[] = [];
    if (m !== undefined && scope !== undefined) {
      for (let j = 0; j < m.prog.imports.length; j++) {
        const d = m.prog.imports[j];
        row.push(
          d !== undefined && ((d.names.length === 0 && d.namespace === undefined) || scope.used.has(j)),
        );
      }
    }
    kept.push(row);
  }
  const order = evaluationOrder(modules, kept);
  const evaluated = order.length;
  const seen = new Map<number, boolean>();
  for (const i of order) seen.set(i, true);
  for (const i of allOrder) {
    if (!seen.has(i)) order.push(i);
  }
  let summaries = summarizeWrites(writes, calls);
  while (true) {
    const found: Diag[] = [];
    const r = checkProgram(modules, order, evaluated, found, assigned, closureAssigned, summaries, 0);
    addPass(r, writes, calls);
    const next = summarizeWrites(writes, calls);
    if (found.length > 0 || sameWrites(next, summaries)) {
      for (const d of found) diags.push(d);
      return r.prog;
    }
    summaries = next;
  }
}

function enter(cx: Cx, scope: ModuleScope): void {
  cx.mod = scope;
  cx.scope = scope.top;
}

interface PassResult {
  prog: TProgram;
  scopes: ModuleScope[];
  writes: Map<string, Writes>;
  calls: Map<string, string[]>;
}

function addPass(r: PassResult, writes: Map<string, Writes>, calls: Map<string, Map<string, boolean>>): void {
  for (const [f, w] of r.writes) {
    let into = writes.get(f);
    if (into === undefined) {
      into = { all: false, props: new Map(), elems: false, missing: false };
      writes.set(f, into);
    }
    addWrites(into, w);
  }
  for (const [f, callees] of r.calls) {
    let into = calls.get(f);
    if (into === undefined) {
      into = new Map();
      calls.set(f, into);
    }
    for (const g of callees) into.set(g, true);
  }
}

function checkProgram(
  modules: Module[],
  order: number[],
  evaluated: number,
  diags: Diag[],
  assigned: Map<string, boolean>,
  closureAssigned: Map<string, boolean>,
  summaries: Map<string, Writes> | undefined,
  dry: number,
): PassResult {
  const scopes: ModuleScope[] = [];
  for (let i = 0; i < modules.length; i++) {
    scopes.push({
      top: { names: new Map(), parent: undefined },
      types: new Map(),
      imports: new Map(),
      used: new Map(),
    });
  }
  const main: TStmt[] = [];
  const funcs: TFunc[] = [];
  const globals: VarSym[] = [];
  const entry = scopes[0];
  if (entry === undefined) {
    return {
      prog: { funcs: funcs, main: main, globals: globals, ranges: new Map() },
      scopes: scopes,
      writes: new Map(),
      calls: new Map(),
    };
  }
  const cx: Cx = {
    diags: diags,
    dry: dry,
    mod: entry,
    scope: entry.top,
    loops: [],
    func: undefined,
    topOrder: new Map(),
    topDone: 0,
    reads: new Map(),
    calls: new Map(),
    topCalls: [],
    ret: undefined,
    nextId: 0,
    assigned: assigned,
    closureAssigned: closureAssigned,
    sharedKeys: new Map(),
    pending: [],
    nextObjId: 0,
    arrayDepth: 0,
    invalidations: 0,
    writes: new Map(),
    summaries: summaries,
    classes: new Map(),
    ctor: undefined,
    exactThis: false,
    covariantUses: [],
    typeParams: new Map(),
    genericClasses: new Map(),
    closures: [],
    arrows: 0,
    generics: new Map(),
    fnInstances: new Map(),
    instanceBodies: [],
    instance: undefined,
    constraints: [],
  };
  for (const i of order) {
    const m = modules[i];
    const scope = scopes[i];
    if (m === undefined || scope === undefined) continue;
    enter(cx, scope);
    registerTypes(cx, m.prog.body);
    rejectGenerics(cx, m.prog.body);
  }
  for (const i of order) importNames(cx, modules, scopes, i);
  for (const i of order) {
    const scope = scopes[i];
    if (scope === undefined) continue;
    enter(cx, scope);
    resolveTypes(cx);
  }
  for (const i of order) {
    const m = modules[i];
    const scope = scopes[i];
    if (m === undefined || scope === undefined) continue;
    enter(cx, scope);
    let deferred: ClassDecl[] = [];
    for (const s of m.prog.body) {
      if (s.kind === "FuncDecl") declareFunction(cx, scope.top, s, "f" + i + "_" + s.name);
      if (s.kind !== "ClassDecl") continue;
      if (baseDeclared(cx, s)) declareClass(cx, scope.top, s, "c" + i + "_" + s.name);
      else deferred.push(s);
    }
    let progress = true;
    while (progress) {
      progress = false;
      const rest: ClassDecl[] = [];
      for (const c of deferred) {
        if (baseDeclared(cx, c)) {
          declareClass(cx, scope.top, c, "c" + i + "_" + c.name);
          progress = true;
        } else rest.push(c);
      }
      deferred = rest;
    }
    for (const c of deferred) declareClass(cx, scope.top, c, "c" + i + "_" + c.name);
    predeclare(cx, scope.top, m.prog.body, true);
  }
  for (const i of order) importValues(modules, scopes, i);
  let n = 0;
  for (const i of order) {
    const m = modules[i];
    const scope = scopes[i];
    if (m === undefined || scope === undefined) continue;
    enter(cx, scope);
    const stmts: TStmt[] = [];
    let env = newEnv();
    for (const s of m.prog.body) env = checkStmt(cx, s, env, stmts);
    if (n < evaluated) {
      for (const s of stmts) main.push(s);
    }
    n += 1;
  }
  for (const i of order) {
    const m = modules[i];
    const scope = scopes[i];
    if (m === undefined || scope === undefined) continue;
    enter(cx, scope);
    for (const s of m.prog.body) {
      if (s.kind === "ClassDecl") checkClassBodies(cx, scope.top, s, funcs);
      if (s.kind !== "FuncDecl") continue;
      const f = checkFunctionBody(cx, scope.top, s, m.dir);
      if (f !== undefined && f.sym.typeParams.length === 0) funcs.push(f);
    }
  }
  checkInstanceBodies(cx, funcs);
  reportCovariantUses(cx);
  checkConstraints(cx);
  recordInstanceClasses(cx);
  checkTopLevelCalls(cx);
  for (const scope of scopes) {
    for (const [name, b] of scope.top.names) {
      if (b.k === "var" && b.sym.global && !scope.imports.has(name)) globals.push(b.sym);
      if (b.k !== "class" || scope.imports.has(name)) continue;
      for (const p of b.cls.staticProps.values()) {
        if (p.global) globals.push(p);
      }
    }
  }
  return {
    prog: { funcs: funcs, main: main, globals: globals, ranges: new Map() },
    scopes: scopes,
    writes: cx.writes,
    calls: cx.calls,
  };
}

function importNames(cx: Cx, modules: Module[], scopes: ModuleScope[], i: number): void {
  const m = modules[i];
  const scope = scopes[i];
  if (m === undefined || scope === undefined) return;
  enter(cx, scope);
  for (let j = 0; j < m.prog.imports.length; j++) {
    const d = m.prog.imports[j];
    const target = modules[m.deps[j] ?? -1];
    const targetScope = scopes[m.deps[j] ?? -1];
    if (d === undefined || target === undefined || targetScope === undefined) continue;
    const from = target.prog.body;
    const ns = d.namespace;
    if (ns !== undefined) {
      if (declaresAny(m.prog.body, ns.name)) {
        report(cx, ns.pos, "Import declaration conflicts with local declaration of '" + ns.name + "'.");
      } else if (scope.imports.has(ns.name)) {
        report(cx, ns.pos, "Duplicate identifier '" + ns.name + "'.");
      } else {
        scope.imports.set(ns.name, j);
        scope.top.names.set(ns.name, { k: "ns", mod: targetScope, body: from, from: d.from });
      }
    }
    for (const n of d.names) {
      if (declaresAny(m.prog.body, n.name)) {
        report(cx, n.pos, "Import declaration conflicts with local declaration of '" + n.name + "'.");
        continue;
      }
      if (scope.imports.has(n.name)) {
        report(cx, n.pos, "Duplicate identifier '" + n.name + "'.");
        continue;
      }
      const isType = declares(from, n.name, true, true);
      if (!isType && !declares(from, n.name, false, true)) {
        const declared = declaresAny(from, n.name);
        report(
          cx,
          n.pos,
          "Module '\"" + d.from + "\"' " +
            (declared
              ? "declares '" + n.name + "' locally, but it is not exported."
              : "has no exported member '" + n.name + "'."),
        );
        continue;
      }
      scope.imports.set(n.name, j);
      const entry = isType ? targetScope.types.get(n.name) : undefined;
      if (entry !== undefined) scope.types.set(n.name, entry);
    }
  }
}

function importValues(modules: Module[], scopes: ModuleScope[], i: number): void {
  const m = modules[i];
  const scope = scopes[i];
  if (m === undefined || scope === undefined) return;
  for (const [name, j] of scope.imports) {
    const decl = m.prog.imports[j];
    if (decl !== undefined && decl.namespace !== undefined) continue;
    const d = m.deps[j] ?? -1;
    const target = modules[d];
    const targetScope = scopes[d];
    if (target === undefined || targetScope === undefined) continue;
    const b = targetScope.top.names.get(name);
    if (b !== undefined && declares(target.prog.body, name, false, true)) scope.top.names.set(name, b);
  }
}

function checkTopLevelCalls(cx: Cx): void {
  const reported = new Map<number, boolean>();
  for (const c of cx.topCalls) {
    if (reported.has(c.pos)) continue;
    const v = readBeforeDeclaration(cx, c);
    if (v === undefined) continue;
    reported.set(c.pos, true);
    const effect = v.name.includes(".") ? "reads undefined" : "throws a ReferenceError";
    report(
      cx,
      c.pos,
      "'" + c.callee.name + "' can read '" + v.name + "' before its declaration has run (JavaScript " +
        effect +
        "); tsac requires the declaration to run before the call",
    );
  }
}

function readBeforeDeclaration(cx: Cx, c: TopCall): VarSym | undefined {
  const seen = new Map<string, boolean>();
  seen.set(c.callee.cname, true);
  const work = [c.callee.cname];
  for (let i = 0; i < work.length; i++) {
    const f = work[i];
    if (f === undefined) break;
    for (const v of cx.reads.get(f) ?? []) {
      const order = cx.topOrder.get(v.id);
      if (order !== undefined && order >= c.done) return v;
    }
    for (const g of cx.calls.get(f) ?? []) {
      if (seen.has(g)) continue;
      seen.set(g, true);
      work.push(g);
    }
  }
  return undefined;
}
