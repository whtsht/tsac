// Devirtualization of method calls.
//
// A method call goes through the vtable of the receiver's class (TExpr "method"). The call runs one
// method when every class that the receiver can have at run time has the same method in the slot; it
// is then called directly, so that the C compiler can inline it. Three facts bound the classes.
//
// - The sound type system guarantees that the receiver is an instance of the class of its static type,
//   of a class derived from it, or, for an instance of a generic class, of another instance of the class
//   that is converted to it by covariance, or of a class derived from such an instance.
// - The whole program is compiled at once, so the classes whose instances exist are those that some
//   `new` expression creates.
// - The classes of the values that flow into a variable or a property (see classFlow) are those of the
//   values that the program assigns to it. A property is identified by its name, as in src/opt/range.ts.

import { ClassDesc, FuncSym, TExpr, TProgram, TStmt } from "../tir.ts";
import { exprsOf } from "./walk.ts";

export function devirtualize(prog: TProgram): void {
  const exprs = exprsOf(prog);
  const created = createdClasses(exprs);
  for (const e of exprs) {
    if (e.k === "method") e.direct = singleTarget(e.fn, e.cls, created);
  }
  const flow = classFlow(prog, exprs, created);
  for (const e of exprs) {
    if (e.k === "method" && e.direct === undefined) e.direct = flowTarget(flow, e.fn, e.args[0]);
  }
}

// The classes that `new` creates, by layout id
export function createdClasses(exprs: TExpr[]): Map<string, ClassDesc> {
  const created = new Map<string, ClassDesc>();
  for (const e of exprs) {
    if (e.k === "new" && e.layout.cls !== undefined) created.set(e.layout.id, e.layout.cls);
  }
  return created;
}

// The methods that the created classes that a receiver of static class cls can have run for the slot of
// fn
export function createdTargets(fn: FuncSym, cls: ClassDesc, created: Map<string, ClassDesc>): FuncSym[] {
  const out: FuncSym[] = [];
  const slot = fn.vslot;
  if (slot === undefined) return out;
  const roots = staticClasses(cls);
  for (const c of created.values()) {
    const m = c.vtable[slot.index];
    if (m !== undefined && derivesFromAny(c, roots)) out.push(m);
  }
  return out;
}

// The method that every created class that a receiver of static class cls can have runs for the slot of
// fn, or undefined when they run different methods or no such class is created
function singleTarget(fn: FuncSym, cls: ClassDesc, created: Map<string, ClassDesc>): FuncSym | undefined {
  const slot = fn.vslot;
  if (slot === undefined) return undefined;
  const roots = staticClasses(cls);
  let target: FuncSym | undefined = undefined;
  for (const c of created.values()) {
    if (!derivesFromAny(c, roots)) continue;
    const m = c.vtable[slot.index];
    if (m === undefined || (target !== undefined && m !== target)) return undefined;
    target = m;
  }
  return target;
}

// The layout ids of cls and of the instances converted to it by covariance, directly or through other
// instances
function staticClasses(cls: ClassDesc): Map<string, boolean> {
  const out = new Map<string, boolean>();
  const todo: ClassDesc[] = [cls];
  for (let c = todo.pop(); c !== undefined; c = todo.pop()) {
    if (out.has(c.layout.id)) continue;
    out.set(c.layout.id, true);
    for (const s of c.covariantSources) todo.push(s);
  }
  return out;
}

function derivesFromAny(c: ClassDesc, roots: Map<string, boolean>): boolean {
  for (let d: ClassDesc | undefined = c; d !== undefined; d = d.base) {
    if (roots.has(d.layout.id)) return true;
  }
  return false;
}

// The classes of the values that variables and properties can hold. The analysis looks at the whole
// program without considering the order of the statements: a variable or a property holds the values
// of the expressions assigned to it, and a parameter those of the arguments of the calls. It follows
// values through declarations, assignments, object literals and calls, and gives up on a key that can
// receive a value from elsewhere, such as an array element, a returned value or a parameter of an arrow
// function.
interface Flow {
  // The classes, by layout id, of the instances that each key can hold: a variable by C name or a
  // property by "." and its name
  classes: Map<string, Map<string, ClassDesc>>;
  // The keys that can hold a value that the analysis does not follow
  unknown: Map<string, boolean>;
  // The variables whose values come only from their declaration, assignments and, for a parameter of a
  // C function, the arguments of calls
  tracked: Map<string, boolean>;
  // The methods of each vtable slot, by the C name of the method that added the slot
  slots: Map<string, FuncSym[]>;
  changed: boolean;
}

function classFlow(prog: TProgram, exprs: TExpr[], created: Map<string, ClassDesc>): Flow {
  const f: Flow = {
    classes: new Map(),
    unknown: new Map(),
    tracked: new Map(),
    slots: new Map(),
    changed: true,
  };
  const decls: { key: string; init: TExpr }[] = [];
  for (const fn of prog.funcs) {
    if (fn.intrinsic === undefined) {
      for (const p of fn.sym.params) f.tracked.set(p.cname, true);
      addDecls(f, decls, fn.body);
    }
    const slot = fn.sym.vslot;
    if (slot !== undefined) {
      const methods = f.slots.get(slot.root.cname) ?? [];
      methods.push(fn.sym);
      f.slots.set(slot.root.cname, methods);
    }
  }
  addDecls(f, decls, prog.main);
  for (const e of exprs) {
    if (e.k === "closure") addDecls(f, decls, e.body);
  }
  // The runtime calls toString methods to convert instances to strings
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

// Collects the declarations in body, outside the bodies of arrow functions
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
  }
}

// Records the values that e passes to variables, properties and parameters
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
    // The constructor's first parameter is the new object
    flowArgs(f, [e.init], e.args, 1);
    const self = e.init.params[0];
    if (self !== undefined) flowInto(f, self.cname, classesOf(f, e));
  } else if (e.k === "method") {
    const slot = e.fn.vslot;
    const fns = e.direct !== undefined
      ? [e.direct]
      : slot === undefined
      ? undefined
      : f.slots.get(slot.root.cname);
    if (fns !== undefined) flowArgs(f, fns, e.args, 0);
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

// Records that key can hold the instances of classes, or values that the analysis does not follow when
// classes is undefined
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

// The classes of the instances that e can evaluate to, or undefined when the analysis does not follow
// its value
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

// The method that every class that the flow analysis finds for the receiver runs for the slot of fn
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
