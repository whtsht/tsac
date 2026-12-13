// Escape analysis of objects and function values.
//
// An allocation (objlit, new whose constructor has been inlined, or closure with captured values) is
// stored in the frame of the C function that runs it when its value cannot be reached after that
// function returns. The analysis looks at one C function at a time: a function's body with the bodies
// inlined into it, the top-level code, or the body of an arrow function. It does not consider the order
// of the statements.
//
// The value of an allocation flows into variables, and from them into further variables and uses. It
// escapes when it flows into a use other than those below, such as a store into a property or an array,
// or a return from the C function. The uses that keep the value in the frame are the object of a
// property access, an operand of a comparison or a test, the function value of a call or of forEach,
// and an argument of a call whose callee does not let the parameter escape.
//
// The summary of a function tells for each parameter whether the value passed to it can be reached
// after the call returns: whether the parameter escapes in the analysis of the function's own frame.
// Summaries start with no parameter escaping and are recomputed until they no longer change, so that
// recursive functions get summaries that hold for their own calls. A method call that is not
// devirtualized uses the summaries of every method of the slot and of the methods that the created
// classes of the receiver run for the call, since a receiver converted by covariance from another
// instance of a generic class runs a method of another slot. The runtime implements intrinsic functions,
// whose parameters escape.
//
// Each allocation in the frame has one storage location, which it overwrites each time it runs. It runs
// again only in a later iteration of the innermost loop that contains it, so every variable that it
// flows into must be declared in the body of that loop, and must not keep the previous iteration's value.

import { ClassDesc, FuncSym, LValue, TExpr, TProgram, TStmt, VarSym } from "../tir.ts";
import { createdClasses, createdTargets } from "./devirt.ts";
import { exprsOf } from "./walk.ts";

// The destination of a value: a variable by C name, ESCAPE, or USE for a use that keeps it in the frame
const ESCAPE = "!";
const USE = ".";

// An allocation that the analysis can move to the frame
type Alloc = (TExpr & { k: "objlit" }) | (TExpr & { k: "new" }) | (TExpr & { k: "closure" });

interface Site {
  e: Alloc;
  loop: number;
}

interface Summaries {
  // Whether each parameter escapes, by the C name of the function
  escapes: Map<string, boolean[]>;
  // The methods of each vtable slot, by the C name of the method that added the slot
  slots: Map<string, FuncSym[]>;
  // The classes that `new` creates, by layout id
  created: Map<string, ClassDesc>;
  // Set for the last analysis of the frames, which moves allocations to the frames
  final: boolean;
}

interface Frame {
  sums: Summaries;
  sites: Site[];
  // Edges from a site ("#" and its index) or a variable to the variables it flows into
  edges: Map<string, string[]>;
  escaped: Map<string, boolean>;
  // The innermost loop around the declaration of each variable; 0 is no loop
  declLoop: Map<string, number>;
  // The enclosing loop of each loop, by number
  loopParent: number[];
  loop: number;
  // The destinations of the values that the return statements give, innermost inline body last
  rets: string[];
  // Arrow function bodies found in this frame, which are analyzed as frames of their own
  arrows: TStmt[][];
}

export function analyzeEscapes(prog: TProgram): void {
  const sums: Summaries = {
    escapes: new Map(),
    slots: new Map(),
    created: createdClasses(exprsOf(prog)),
    final: false,
  };
  for (const fn of prog.funcs) {
    const escapes: boolean[] = [];
    for (let i = 0; i < fn.sym.params.length; i++) escapes.push(fn.intrinsic !== undefined);
    sums.escapes.set(fn.sym.cname, escapes);
    const slot = fn.sym.vslot;
    if (slot !== undefined) {
      const methods = sums.slots.get(slot.root.cname) ?? [];
      methods.push(fn.sym);
      sums.slots.set(slot.root.cname, methods);
    }
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const fn of prog.funcs) {
      if (fn.intrinsic !== undefined) continue;
      const f = analyzeFrame(sums, fn.body);
      const old = sums.escapes.get(fn.sym.cname) ?? [];
      const escapes: boolean[] = [];
      for (let i = 0; i < fn.sym.params.length; i++) {
        const p = fn.sym.params[i];
        // A cell stores the parameter's value in the heap
        const e = p === undefined || p.cell || f.escaped.has(p.cname);
        if (e !== old[i]) changed = true;
        escapes.push(e);
      }
      sums.escapes.set(fn.sym.cname, escapes);
    }
  }
  sums.final = true;
  const bodies: TStmt[][] = [prog.main];
  for (const f of prog.funcs) bodies.push(f.body);
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    if (b === undefined) break;
    for (const a of analyzeFrame(sums, b).arrows) bodies.push(a);
  }
}

function analyzeFrame(sums: Summaries, body: TStmt[]): Frame {
  const f: Frame = {
    sums: sums,
    sites: [],
    edges: new Map(),
    escaped: new Map(),
    declLoop: new Map(),
    loopParent: [0],
    loop: 0,
    rets: [ESCAPE],
    arrows: [],
  };
  stmts(f, body);
  // A source that flows into an escaping variable escapes
  const preds: Map<string, string[]> = new Map();
  for (const [src, dsts] of f.edges) {
    for (const d of dsts) {
      const ps = preds.get(d);
      if (ps === undefined) preds.set(d, [src]);
      else ps.push(src);
    }
  }
  const work: string[] = [];
  for (const [k, v] of f.escaped) {
    if (v) work.push(k);
  }
  while (work.length > 0) {
    const k = work.pop();
    if (k === undefined) break;
    for (const p of preds.get(k) ?? []) {
      if (!f.escaped.has(p)) {
        f.escaped.set(p, true);
        work.push(p);
      }
    }
  }
  for (let i = 0; i < f.sites.length && sums.final; i++) {
    const s = f.sites[i];
    if (s !== undefined && !f.escaped.has("#" + i) && staysInLoop(f, "#" + i, s.loop)) s.e.stack = true;
  }
  return f;
}

// Whether every variable that the source flows into is declared in the body of loop
function staysInLoop(f: Frame, src: string, loop: number): boolean {
  const seen: Map<string, boolean> = new Map();
  const work = [src];
  while (work.length > 0) {
    const k = work.pop();
    if (k === undefined) break;
    for (const d of f.edges.get(k) ?? []) {
      if (seen.has(d)) continue;
      seen.set(d, true);
      if (!loopContains(f, loop, f.declLoop.get(d) ?? 0)) return false;
      work.push(d);
    }
  }
  return true;
}

function loopContains(f: Frame, outer: number, inner: number): boolean {
  let l = inner;
  while (l !== outer) {
    if (l === 0) return false;
    l = f.loopParent[l] ?? 0;
  }
  return true;
}

function to(f: Frame, src: string, dst: string): void {
  if (dst === USE) return;
  if (dst === ESCAPE) {
    f.escaped.set(src, true);
    return;
  }
  const ds = f.edges.get(src);
  if (ds === undefined) f.edges.set(src, [dst]);
  else ds.push(dst);
}

// The destination of a value assigned to v. Cells and global variables are outside the frame.
function varDst(v: VarSym): string {
  return v.cell || v.global ? ESCAPE : v.cname;
}

function declare(f: Frame, v: VarSym): string {
  f.declLoop.set(v.cname, f.loop);
  return varDst(v);
}

function enterLoop(f: Frame): number {
  const outer = f.loop;
  f.loop = f.loopParent.length;
  f.loopParent.push(outer);
  return outer;
}

function site(f: Frame, e: Alloc, dst: string): void {
  to(f, "#" + f.sites.length, dst);
  f.sites.push({ e: e, loop: f.loop });
}

function stmts(f: Frame, body: TStmt[]): void {
  for (const s of body) stmt(f, s);
}

function stmt(f: Frame, s: TStmt): void {
  switch (s.k) {
    case "decl": {
      const d = declare(f, s.sym);
      if (s.init !== undefined) flow(f, s.init, d);
      return;
    }
    case "expr":
      flow(f, s.e, USE);
      return;
    case "if":
      flow(f, s.cond, USE);
      stmts(f, s.then);
      stmts(f, s.els);
      return;
    case "while":
    case "dowhile": {
      const outer = enterLoop(f);
      flow(f, s.cond, USE);
      stmts(f, s.body);
      f.loop = outer;
      return;
    }
    case "for": {
      stmts(f, s.init);
      const outer = enterLoop(f);
      if (s.cond !== undefined) flow(f, s.cond, USE);
      if (s.update !== undefined) flow(f, s.update, USE);
      stmts(f, s.body);
      f.loop = outer;
      return;
    }
    case "forof":
    case "mapforof": {
      flow(f, s.iter, USE);
      const outer = enterLoop(f);
      stmts(f, s.body);
      f.loop = outer;
      return;
    }
    case "throw":
      if (s.message !== undefined) flow(f, s.message, ESCAPE);
      return;
    case "throwobj":
      flow(f, s.e, ESCAPE);
      return;
    case "return":
      if (s.e !== undefined) flow(f, s.e, f.rets[f.rets.length - 1] ?? ESCAPE);
      return;
    case "break":
    case "continue":
      return;
    case "block":
      stmts(f, s.body);
      return;
    case "switch":
      flow(f, s.init, declare(f, s.sym));
      for (const t of s.tests) {
        if (t !== undefined) flow(f, t, USE);
      }
      for (const b of s.bodies) stmts(f, b);
      return;
  }
}

function lvalue(f: Frame, lv: LValue): void {
  if (lv.k === "prop") flow(f, lv.obj, USE);
  if (lv.k === "elem") {
    flow(f, lv.arr, USE);
    flow(f, lv.index, USE);
  }
  if (lv.k === "arrlen") flow(f, lv.arr, USE);
}

function flows(f: Frame, es: TExpr[], dst: string): void {
  for (const e of es) flow(f, e, dst);
}

// Whether the value passed to parameter i of fn can escape. A method that declares fewer parameters than
// the slot ignores the others.
function paramEscapes(f: Frame, fn: FuncSym, i: number): boolean {
  const escapes = f.sums.escapes.get(fn.cname);
  if (escapes === undefined) return true;
  return i < escapes.length && escapes[i] === true;
}

// Records where the arguments of a call of one of fns flow; they start at parameter first
function callArgs(f: Frame, fns: FuncSym[], args: TExpr[], first: number): void {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === undefined) continue;
    let escapes = false;
    for (const fn of fns) {
      if (paramEscapes(f, fn, first + i)) escapes = true;
    }
    flow(f, a, escapes ? ESCAPE : USE);
  }
}

// Records where the value of e and the values of its operands flow
function flow(f: Frame, e: TExpr, dst: string): void {
  switch (e.k) {
    case "num":
    case "bool":
    case "str":
    case "undef":
    case "null":
      return;
    case "var":
      to(f, e.sym.cname, dst);
      return;
    case "assign":
      if (e.target.k === "var") {
        flow(f, e.value, varDst(e.target.sym));
        to(f, e.target.sym.cname, dst);
        return;
      }
      lvalue(f, e.target);
      flow(f, e.value, ESCAPE);
      return;
    case "compound":
    case "append":
      lvalue(f, e.target);
      flow(f, e.value, USE);
      return;
    case "update":
      lvalue(f, e.target);
      return;
    case "objlit":
      for (const x of e.inits) flow(f, x.value, ESCAPE);
      site(f, e, dst);
      return;
    case "new": {
      const init = e.init;
      if (init === undefined) {
        flows(f, e.args, ESCAPE);
        site(f, e, dst);
        return;
      }
      // A constructor that is not inlined takes the instance as its first parameter
      callArgs(f, [init], e.args, 1);
      if (!paramEscapes(f, init, 0)) site(f, e, dst);
      return;
    }
    case "closure":
      flows(f, e.caps, ESCAPE);
      f.arrows.push(e.body);
      // A function without captured values has one static function value
      if (e.caps.length > 0) site(f, e, dst);
      return;
    case "cond":
      flow(f, e.cond, USE);
      flow(f, e.then, dst);
      flow(f, e.els, dst);
      return;
    case "logical":
    case "coalesce":
      flow(f, e.l, dst);
      flow(f, e.r, dst);
      return;
    case "seq":
      flow(f, e.first, USE);
      flow(f, e.then, dst);
      return;
    case "cast":
      flow(f, e.e, dst);
      return;
    case "inline":
      for (let i = 0; i < e.args.length; i++) {
        const a = e.args[i];
        const p = e.params[i];
        if (a !== undefined) flow(f, a, p === undefined ? ESCAPE : declare(f, p));
      }
      f.rets.push(dst);
      stmts(f, e.body);
      f.rets.pop();
      return;
    case "prop":
    case "neg":
    case "bitnot":
    case "not":
    case "isundef":
    case "isnull":
    case "truthy":
    case "typeof":
    case "typeis":
    case "strlen":
    case "arrlen":
      flow(f, e.k === "prop" ? e.obj : e.e, USE);
      return;
    case "arith":
    case "cmp":
    case "and":
    case "or":
    case "concat":
      flow(f, e.l, USE);
      flow(f, e.r, USE);
      return;
    case "fcall":
      flow(f, e.f, USE);
      flows(f, e.args, ESCAPE);
      return;
    case "foreach":
      flow(f, e.arr, USE);
      flow(f, e.f, USE);
      return;
    case "index":
      flow(f, e.arr, USE);
      flow(f, e.index, USE);
      return;
    case "newarr":
      flow(f, e.len, USE);
      return;
    case "push":
      flow(f, e.arr, USE);
      flow(f, e.value, ESCAPE);
      return;
    case "arrlit":
      flows(f, e.elems, ESCAPE);
      return;
    // tostr runs toString on an object, and box stores the value in a tagged value
    case "box":
    case "unbox":
    case "tostr":
      flow(f, e.e, ESCAPE);
      return;
    case "strfn":
    case "arrfn":
    case "mapfn":
    case "math":
    case "log":
      flows(f, e.args, ESCAPE);
      return;
    case "call":
      callArgs(f, [e.fn], e.args, 0);
      return;
    case "method": {
      const slot = e.fn.vslot;
      const methods = slot === undefined ? undefined : f.sums.slots.get(slot.root.cname);
      const fns = e.direct !== undefined
        ? [e.direct]
        : slot === undefined || methods === undefined
        ? undefined
        : methods.concat(createdTargets(slot.index, e.cls, f.sums.created));
      if (fns === undefined) flows(f, e.args, ESCAPE);
      else callArgs(f, fns, e.args, 0);
      return;
    }
  }
}
