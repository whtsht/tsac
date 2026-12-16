import { ClassDecl, Expr, FuncDecl, Param, Stmt } from "./ast.ts";
import { Diag } from "./diag.ts";
import { evaluationOrder, Module } from "./modules.ts";
import { FuncSym, TFunc, TProgram, TStmt, VarSym } from "./tir.ts";
import { Type } from "./types.ts";
import {
  Binding,
  Cx,
  Env,
  ExportTarget,
  ModuleScope,
  report,
  Scope,
  TopCall,
  Writes,
} from "./checker/context.ts";
import { addWrites, newEnv, sameWrites, summarizeWrites } from "./checker/env.ts";
import { declares, declaresAny, predeclare, symbolMemberName, symbolVar } from "./checker/names.ts";
import {
  baseDeclared,
  checkBaseEscape,
  checkCtorEnd,
  checkNoCtor,
  checkSuperCall,
  ctorBody,
  declareClass,
  methodKey,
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
import { bindDefaults, checkFunctionEnd, checkStmt, declareNestedFunctions } from "./checker/stmt.ts";
import { checkExpr } from "./checker/expr.ts";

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
  return checkBody(cx, top, fn, f.params, f.body, f.pos, typeParamScope(fn.typeParams));
}

// A class member named [X] needs X to be a constant of type symbol.
function checkComputedNames(cx: Cx, c: ClassDecl): void {
  for (const f of c.fields) checkComputedName(cx, f.name, f.pos);
  for (const m of c.methods) checkComputedName(cx, m.name, m.pos);
}

function checkComputedName(cx: Cx, name: string, pos: number): void {
  if (name.slice(0, 1) !== "[") return;
  const sym = symbolVar(cx, name.slice(1, -1));
  if (sym === undefined) report(cx, pos, "A computed property name must be of type 'symbol'.");
  else symbolMemberName(cx, sym, pos);
}

function checkClassBodies(cx: Cx, top: Scope, c: ClassDecl, funcs: TFunc[]): void {
  const b = top.names.get(c.name);
  if (b === undefined || b.k !== "class" || b.cls.decl !== c) return;
  const cls = b.cls;
  checkBaseEscape(cx, cls);
  checkComputedNames(cx, c);
  const ctor = c.ctor;
  const init = cls.ctor;
  const out: TFunc[] = [];
  if (ctor === undefined || init === undefined) checkNoCtor(cx, cls);
  else {
    cx.ctor = cls;
    out.push(
      checkBody(
        cx,
        top,
        init,
        ctor.params,
        ctorBody(c, ctor, init),
        ctor.pos,
        typeParamScope(cls.typeParams),
      ),
    );
    cx.ctor = undefined;
  }
  for (const m of c.methods) {
    const fn = cls.methods.get(methodKey(m));
    if (fn !== undefined) {
      const typeParams = typeParamScope(cls.typeParams.concat(fn.typeParams));
      out.push(checkBody(cx, top, fn, m.params, m.body, m.pos, typeParams));
    }
  }
  for (const f of out) {
    if (cls.typeParams.length === 0 && f.sym.typeParams.length === 0) funcs.push(f);
  }
  for (const m of c.statics) {
    const fn = cls.statics.get(m.name);
    if (fn === undefined) continue;
    const f = checkBody(cx, top, fn, m.params, m.body, m.pos, typeParamScope(fn.typeParams));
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
    const f = checkBody(cx, w.mod.top, w.fn, w.params, w.body, w.pos, w.bindings);
    funcs.push(f);
    cx.ctor = undefined;
    cx.instance = undefined;
  }
}

// Checks the property initializers of the class of the constructor being checked, as assignments to
// 'this'. They run when the constructor starts, or in a derived class when 'super' returns
// (ECMA-262 InitializeInstanceElements), and they see the scope of the class and 'this', not the
// parameters and variables of the constructor.
function checkFieldInits(cx: Cx, top: Scope, scope: Scope, env: Env, out: TStmt[]): void {
  const c = cx.ctor;
  const self = scope.names.get("this");
  if (c === undefined || self === undefined) return;
  const names = new Map<string, Binding>();
  names.set("this", self);
  cx.scope = { names: names, parent: top };
  for (const f of c.decl.fields) {
    const init = f.init;
    if (init === undefined) continue;
    const target: Expr = {
      kind: "Member",
      object: { kind: "Ident", name: "this", pos: f.pos },
      name: f.name,
      pos: f.pos,
    };
    const r = checkExpr(cx, { kind: "Assign", op: "=", target: target, value: init, pos: f.pos }, env, true);
    out.push({ k: "expr", e: r.e });
  }
  cx.scope = scope;
}

function checkBody(
  cx: Cx,
  top: Scope,
  fn: FuncSym,
  params: Param[],
  stmts: Stmt[],
  pos: number,
  typeParams: Map<string, Type>,
): TFunc {
  const scope: Scope = { names: new Map(), parent: top };
  for (const p of fn.params) scope.names.set(p.name, { k: "var", sym: p });
  cx.scope = scope;
  cx.func = fn.cname;
  cx.ret = fn.ret;
  cx.typeParams = typeParams;
  const body: TStmt[] = [];
  const inits: (Expr | undefined)[] = [];
  for (const p of params) inits.push(p.init);
  let env = bindDefaults(cx, fn.params.slice(fn.params.length - params.length), inits, newEnv(), body);
  predeclare(cx, scope, stmts, false);
  declareNestedFunctions(cx, stmts, body);
  let supers = 0;
  if (cx.ctor !== undefined && cx.ctor.decl.base === undefined) checkFieldInits(cx, top, scope, env, body);
  for (const s of stmts) {
    const call = cx.ctor === undefined ? undefined : superCallOf(s);
    if (call === undefined) {
      env = checkStmt(cx, s, env, body);
      continue;
    }
    supers += 1;
    const e = checkSuperCall(cx, call, env);
    if (e !== undefined) body.push({ k: "expr", e: e });
    if (supers === 1) checkFieldInits(cx, top, scope, env, body);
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
          d !== undefined && !d.typeOnly &&
            (d.reexport || (d.names.length === 0 && d.namespace === undefined) || scope.used.has(j)),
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
      exports: new Map(),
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
    aliasDepth: 0,
    nextObjId: 0,
    instanceNames: new Map(),
    arrayDepth: 0,
    invalidations: 0,
    assignedLog: undefined,
    writes: new Map(),
    summaries: summaries,
    classes: new Map(),
    ctor: undefined,
    typeParams: new Map(),
    genericClasses: new Map(),
    closures: [],
    arrows: 0,
    generics: new Map(),
    fnInstances: new Map(),
    instanceBodies: [],
    instance: undefined,
    constraints: [],
    symbols: new Map(),
    freshSymbols: new Set(),
  };
  for (const i of order) {
    const m = modules[i];
    const scope = scopes[i];
    if (m === undefined || scope === undefined) continue;
    enter(cx, scope);
    registerTypes(cx, m.prog.body);
    rejectGenerics(cx, m.prog.body);
  }
  collectExports(cx, modules, scopes);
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
  checkConstraints(cx);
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

// Fills each module's export table: its exported declarations and export list, then its re-exports.
function collectExports(cx: Cx, modules: Module[], scopes: ModuleScope[]): void {
  for (let i = 0; i < modules.length; i++) {
    const m = modules[i];
    const scope = scopes[i];
    if (m === undefined || scope === undefined) continue;
    const body = m.prog.body;
    for (const s of body) {
      if (s.kind !== "TypeDecl" && s.kind !== "FuncDecl" && s.kind !== "VarDecl" && s.kind !== "ClassDecl") {
        continue;
      }
      if (s.exported) scope.exports.set(s.name, exportOf(scope, body, s.name, true));
    }
    for (const e of m.prog.exports) {
      if (declaresAny(body, e.name)) scope.exports.set(e.as, exportOf(scope, body, e.name, false));
      else {
        report(
          cx,
          e.pos,
          "Cannot export '" + e.name + "'. Only local declarations can be exported from a module.",
        );
      }
    }
  }
  for (let i = 0; i < modules.length; i++) {
    const m = modules[i];
    const scope = scopes[i];
    if (m === undefined || scope === undefined) continue;
    for (let j = 0; j < m.prog.imports.length; j++) {
      const d = m.prog.imports[j];
      const dep = m.deps[j] ?? -1;
      const target = modules[dep];
      if (d === undefined || !d.reexport || target === undefined) continue;
      for (const n of d.names) {
        const t = resolveExport(modules, scopes, dep, n.name, 0);
        if (t === undefined) missingExport(cx, d.from, target.prog.body, n.name, n.pos);
        else scope.exports.set(n.name, t);
      }
    }
  }
}

function exportOf(scope: ModuleScope, body: Stmt[], local: string, exportedOnly: boolean): ExportTarget {
  return {
    mod: scope,
    local: local,
    type: declares(body, local, true, exportedOnly),
    value: declares(body, local, false, exportedOnly),
  };
}

// ECMA-262 ResolveExport: follows re-exports to the module that declares the name. The depth bound ends a
// cycle of re-exports, which resolves to nothing.
function resolveExport(
  modules: Module[],
  scopes: ModuleScope[],
  i: number,
  name: string,
  depth: number,
): ExportTarget | undefined {
  const m = modules[i];
  const scope = scopes[i];
  if (m === undefined || scope === undefined || depth > modules.length) return undefined;
  const t = scope.exports.get(name);
  if (t !== undefined) return t;
  for (let j = 0; j < m.prog.imports.length; j++) {
    const d = m.prog.imports[j];
    if (d === undefined || !d.reexport) continue;
    for (const n of d.names) {
      if (n.name === name) return resolveExport(modules, scopes, m.deps[j] ?? -1, name, depth + 1);
    }
  }
  return undefined;
}

function missingExport(cx: Cx, from: string, body: Stmt[], name: string, pos: number): void {
  report(
    cx,
    pos,
    "Module '\"" + from + "\"' " +
      (declaresAny(body, name)
        ? "declares '" + name + "' locally, but it is not exported."
        : "has no exported member '" + name + "'."),
  );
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
    if (d === undefined || d.reexport || target === undefined || targetScope === undefined) continue;
    const ns = d.namespace;
    if (ns !== undefined) {
      if (declaresAny(m.prog.body, ns.name)) {
        report(cx, ns.pos, "Import declaration conflicts with local declaration of '" + ns.name + "'.");
      } else if (scope.imports.has(ns.name)) {
        report(cx, ns.pos, "Duplicate identifier '" + ns.name + "'.");
      } else {
        scope.imports.set(ns.name, j);
        scope.top.names.set(ns.name, { k: "ns", mod: targetScope, from: d.from });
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
      const t = targetScope.exports.get(n.name);
      if (t === undefined) {
        missingExport(cx, d.from, target.prog.body, n.name, n.pos);
        continue;
      }
      scope.imports.set(n.name, j);
      const entry = t.type ? t.mod.types.get(t.local) : undefined;
      if (entry !== undefined) scope.types.set(n.name, entry);
    }
  }
}

// An `import type` binds no value, as TypeScript elides it.
function importValues(modules: Module[], scopes: ModuleScope[], i: number): void {
  const m = modules[i];
  const scope = scopes[i];
  if (m === undefined || scope === undefined) return;
  for (const [name, j] of scope.imports) {
    const decl = m.prog.imports[j];
    if (decl === undefined || decl.namespace !== undefined || decl.typeOnly) continue;
    const targetScope = scopes[m.deps[j] ?? -1];
    const t = targetScope === undefined ? undefined : targetScope.exports.get(name);
    const b = t === undefined || !t.value ? undefined : t.mod.top.names.get(t.local);
    if (b !== undefined) scope.top.names.set(name, b);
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
        "); zelk requires the declaration to run before the call",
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
