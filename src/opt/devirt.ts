import { ClassDesc, FuncSym, TExpr, TProgram, TStmt } from "../tir.ts";
import { exprsOf } from "./walk.ts";

export function devirtualize(prog: TProgram): void {
  const exprs = exprsOf(prog);
  const created = new Map<string, ClassDesc>();
  for (const e of exprs) {
    if (e.k === "new" && e.layout.cls !== undefined) created.set(e.layout.id, e.layout.cls);
  }
  const bySlotRoot = methodsBySlotRoot(prog);
  for (const e of exprs) {
    if (e.k !== "method") continue;
    const createdRun = createdTargets(e.fn, e.cls, created);
    e.direct = createdRun[0];
    for (const m of createdRun) {
      if (m !== e.direct) e.direct = undefined;
    }
    const slot = e.fn.vslot;
    const slotMethods = slot === undefined ? undefined : bySlotRoot.get(slot.root.cname);
    e.possibleCallees = slotMethods === undefined ? createdRun : slotMethods.concat(createdRun);
  }
  const flow = classFlow(prog, exprs, created);
  for (const e of exprs) {
    if (e.k === "method" && e.direct === undefined) e.direct = flowTarget(flow, e.fn, e.args[0]);
  }
}

function methodsBySlotRoot(prog: TProgram): Map<string, FuncSym[]> {
  const out = new Map<string, FuncSym[]>();
  for (const fn of prog.funcs) {
    const slot = fn.sym.vslot;
    if (slot !== undefined) {
      const methods = out.get(slot.root.cname) ?? [];
      methods.push(fn.sym);
      out.set(slot.root.cname, methods);
    }
  }
  return out;
}

function createdTargets(fn: FuncSym, cls: ClassDesc, created: Map<string, ClassDesc>): FuncSym[] {
  const slot = fn.vslot;
  if (slot === undefined) return [];
  const out: FuncSym[] = [];
  for (const c of created.values()) {
    let d: ClassDesc | undefined = c;
    while (d !== undefined && d.layout.id !== cls.layout.id) d = d.base;
    if (d === undefined) continue;
    const m = c.vtable[slot.index];
    if (m === undefined) return [];
    out.push(m);
  }
  return out;
}

interface Flow {
  classes: Map<string, Map<string, ClassDesc>>;
  unknown: Map<string, boolean>;
  tracked: Map<string, boolean>;
  changed: boolean;
}

function classFlow(prog: TProgram, exprs: TExpr[], created: Map<string, ClassDesc>): Flow {
  const f: Flow = {
    classes: new Map(),
    unknown: new Map(),
    tracked: new Map(),
    changed: true,
  };
  const decls: { key: string; init: TExpr }[] = [];
  for (const fn of prog.funcs) {
    if (fn.intrinsic === undefined) {
      for (const p of fn.sym.params) f.tracked.set(p.cname, true);
      addDecls(f, decls, fn.body);
    }
  }
  addDecls(f, decls, prog.main);
  for (const e of exprs) {
    if (e.k === "closure") addDecls(f, decls, e.body);
  }
  for (const cls of created.values()) {
    for (let c: ClassDesc | undefined = cls; c !== undefined; c = c.base) {
      const ts = c.toString;
      if (ts !== undefined) {
        for (const p of ts.params) f.unknown.set(p.cname, true);
      }
    }
  }
  while (f.changed) {
    f.changed = false;
    for (const d of decls) flowInto(f, d.key, classesOf(f, d.init));
    for (const e of exprs) flowStep(f, e);
  }
  return f;
}

function addDecls(f: Flow, out: { key: string; init: TExpr }[], body: TStmt[]): void {
  for (const s of body) {
    if (s.k === "decl") {
      f.tracked.set(s.sym.cname, true);
      if (s.init !== undefined) out.push({ key: s.sym.cname, init: s.init });
    }
    if (s.k === "if") {
      addDecls(f, out, s.then);
      addDecls(f, out, s.els);
    }
    if (s.k === "while" || s.k === "dowhile" || s.k === "forof" || s.k === "mapforof" || s.k === "block") {
      addDecls(f, out, s.body);
    }
    if (s.k === "for") {
      addDecls(f, out, s.init);
      addDecls(f, out, s.body);
    }
    if (s.k === "switch") {
      f.tracked.set(s.sym.cname, true);
      out.push({ key: s.sym.cname, init: s.init });
      for (const b of s.bodies) addDecls(f, out, b);
    }
    if (s.k === "try") {
      addDecls(f, out, s.body);
      if (s.handler !== undefined) addDecls(f, out, s.handler.body);
      addDecls(f, out, s.finalizer);
    }
  }
}

function flowStep(f: Flow, e: TExpr): void {
  if (e.k === "assign") {
    const t = e.target;
    if (t.k === "var") flowInto(f, t.sym.cname, classesOf(f, e.value));
    if (t.k === "prop") flowInto(f, "." + t.name, classesOf(f, e.value));
  } else if (e.k === "objlit") {
    for (const init of e.inits) {
      const field = e.layout.fields[init.field];
      if (field !== undefined) flowInto(f, "." + field.name, classesOf(f, init.value));
    }
  } else if (e.k === "call") {
    flowArgs(f, [e.fn], e.args, 0);
  } else if (e.k === "new" && e.init !== undefined) {
    flowArgs(f, [e.init], e.args, 1);
    const self = e.init.params[0];
    if (self !== undefined) flowInto(f, self.cname, classesOf(f, e));
  } else if (e.k === "method") {
    flowArgs(f, e.direct !== undefined ? [e.direct] : e.possibleCallees, e.args, 0);
  }
}

function flowArgs(f: Flow, fns: FuncSym[], args: TExpr[], first: number): void {
  for (const fn of fns) {
    for (let i = 0; i < args.length; i++) {
      const p = fn.params[first + i];
      const arg = args[i];
      if (p !== undefined && arg !== undefined) flowInto(f, p.cname, classesOf(f, arg));
    }
  }
}

function flowInto(f: Flow, key: string, classes: Map<string, ClassDesc> | undefined): void {
  if (f.unknown.has(key)) return;
  if (classes === undefined) {
    f.unknown.set(key, true);
    f.changed = true;
    return;
  }
  let cur = f.classes.get(key);
  for (const [id, c] of classes) {
    if (cur === undefined) {
      cur = new Map();
      f.classes.set(key, cur);
    }
    if (!cur.has(id)) {
      cur.set(id, c);
      f.changed = true;
    }
  }
}

function keyClasses(f: Flow, key: string): Map<string, ClassDesc> | undefined {
  if (f.unknown.has(key)) return undefined;
  return f.classes.get(key) ?? new Map();
}

function classesOf(f: Flow, e: TExpr): Map<string, ClassDesc> | undefined {
  switch (e.k) {
    case "new": {
      const c = e.layout.cls;
      if (c === undefined) return undefined;
      const out: Map<string, ClassDesc> = new Map();
      out.set(e.layout.id, c);
      return out;
    }
    case "null":
    case "undef":
      return new Map();
    case "var":
      return f.tracked.has(e.sym.cname) ? keyClasses(f, e.sym.cname) : undefined;
    case "prop":
      return keyClasses(f, "." + e.name);
    case "cast":
    case "box":
    case "unbox":
      return classesOf(f, e.e);
    case "assign":
      return classesOf(f, e.value);
    case "seq":
      return classesOf(f, e.then);
    case "cond": {
      const l = classesOf(f, e.then);
      const r = classesOf(f, e.els);
      if (l === undefined || r === undefined) return undefined;
      const out: Map<string, ClassDesc> = new Map();
      for (const [id, c] of l) out.set(id, c);
      for (const [id, c] of r) out.set(id, c);
      return out;
    }
    default:
      return undefined;
  }
}

function flowTarget(f: Flow, fn: FuncSym, recv: TExpr | undefined): FuncSym | undefined {
  const slot = fn.vslot;
  if (slot === undefined || recv === undefined) return undefined;
  const classes = classesOf(f, recv);
  if (classes === undefined) return undefined;
  let target: FuncSym | undefined = undefined;
  for (const c of classes.values()) {
    const m = c.vtable[slot.index];
    if (m === undefined || (target !== undefined && m !== target)) return undefined;
    target = m;
  }
  return target;
}
