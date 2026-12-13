// Integer ranges of numbers.
//
// The analysis finds the local variables and the number properties that hold only integers within the
// range of int32_t, so that the emitter can store such variables in int32_t and compute with integers
// where the result is the same as with doubles. It looks at the whole program without considering the
// order of the statements: the range of a variable or a property is the union of the ranges of the
// values assigned to it. The arguments of the calls of a function are assigned to its parameters. A
// method call that is not devirtualized can run every method of its vtable slot, and the functions of
// arrow functions are called through function values, whose parameters the analysis does not track.
// A property is identified by its name, so the range of a property covers its
// values in every class and object type. The sound type system guarantees that the assignments in the
// program are the only writes of a number property, except for the objects that the runtime creates,
// whose properties are excluded.
//
// A counter that grows in every iteration of a loop would get a larger range in each round of the
// analysis. A variable is therefore no longer an integer once its range has grown too often, except
// for the variable of a counting loop `for (...; i < bound; i += c)` or `while (i < bound) { ...; i += c }`
// whose only assignment in the loop is the update: the condition bounds the value of the update.
//
// A variable that is not assigned after its declaration keeps its value, so a comparison of it limits
// its range in the code that runs only when the comparison holds or only when it fails: the branches of
// an if statement, and the statements after an if statement one of whose branches ends with a jump.

import {
  ClassDesc,
  CmpOp,
  FuncSym,
  IntRange,
  LValue,
  repOfType,
  TExpr,
  TProgram,
  TStmt,
  VarSym,
} from "../tir.ts";
import { createdClasses, createdTargets } from "./devirt.ts";
import { exprsOf, exprsOfStmts } from "./walk.ts";

const INT_MIN = -2147483648;
const INT_MAX = 2147483647;
// The maximum lengths of arrays and strings (TSAC_ARR_MAX_LEN and TSAC_STR_MAX_LEN in the runtime)
const ARR_MAX_LEN = 134217728;
const STR_MAX_LEN = 536870888;
// The number of times that the range of a variable or a property may grow. The parameter of a recursive
// function whose calls change it by one, until a comparison stops the recursion, grows once in each
// round of the analysis, as in the Queens and Permute benchmarks (8 and 7 rounds).
const GROWTH_LIMIT = 10;

// The range of no value, for a variable or a property that has not been assigned yet
const EMPTY: IntRange = { lo: 1, hi: 0 };
const FULL: IntRange = { lo: INT_MIN, hi: INT_MAX };

interface Analysis {
  ranges: Map<string, IntRange>;
  // The keys of variables and properties that may hold a number that is not an int32_t integer
  none: Map<string, boolean>;
  // The local variables that the analysis considers, by C name
  locals: Map<string, boolean>;
  growths: Map<string, number>;
  // The methods of each vtable slot, by the C name of the method that added the slot
  slots: Map<string, FuncSym[]>;
  // The classes that `new` creates, by layout id
  created: Map<string, ClassDesc>;
  // The variables that an assignment writes after their declaration, by C name
  assigned: Map<string, boolean>;
  // The comparisons that hold where the analysis is
  facts: Fact[];
  changed: boolean;
  // While the analysis runs, a variable or a property without a range has no value yet; afterwards it
  // has no range
  final: boolean;
}

// The variable key, which is not assigned after its declaration, compares with op to a value in r
interface Fact {
  key: string;
  op: CmpOp;
  r: IntRange;
}

function newAnalysis(ranges: Map<string, IntRange>, final: boolean): Analysis {
  return {
    ranges: ranges,
    none: new Map(),
    locals: new Map(),
    growths: new Map(),
    slots: new Map(),
    created: new Map(),
    assigned: new Map(),
    facts: [],
    changed: !final,
    final: final,
  };
}

export function analyzeRanges(prog: TProgram): Map<string, IntRange> {
  const a = newAnalysis(new Map(), false);
  const all = exprsOf(prog);
  a.created = createdClasses(all);
  for (const e of all) {
    if ((e.k === "assign" || e.k === "compound" || e.k === "update") && e.target.k === "var") {
      a.assigned.set(e.target.sym.cname, true);
    }
  }
  for (const f of prog.funcs) {
    const code = f.intrinsic;
    if (code !== undefined && code.k === "command") {
      for (const field of code.layout.fields) a.none.set("." + field.name, true);
    }
    if (code === undefined) {
      for (const p of f.sym.params) declare(a, p);
    }
    const slot = f.sym.vslot;
    if (slot !== undefined) {
      const methods = a.slots.get(slot.root.cname) ?? [];
      methods.push(f.sym);
      a.slots.set(slot.root.cname, methods);
    }
  }
  while (a.changed) {
    a.changed = false;
    for (const f of prog.funcs) stmts(a, f.body);
    stmts(a, prog.main);
  }
  const out: Map<string, IntRange> = new Map();
  for (const [k, r] of a.ranges) {
    if (!a.none.has(k) && !isEmpty(r)) out.set(k, r);
  }
  return out;
}

// The range of the value of e with the ranges that the analysis has found, or undefined when e may be a
// number that is not an int32_t integer (or is not a number)
export function rangeOf(ranges: Map<string, IntRange>, e: TExpr): IntRange | undefined {
  return exprRange(newAnalysis(ranges, true), e);
}

function isEmpty(r: IntRange): boolean {
  return r.lo > r.hi;
}

function fits(lo: number, hi: number): IntRange | undefined {
  if (lo > hi) return EMPTY;
  return lo >= INT_MIN && hi <= INT_MAX ? { lo: lo, hi: hi } : undefined;
}

function lookup(a: Analysis, key: string): IntRange | undefined {
  if (a.none.has(key)) return undefined;
  const r = a.ranges.get(key);
  if (r !== undefined) return r;
  return a.final ? undefined : EMPTY;
}

function varKey(a: Analysis, v: VarSym): string | undefined {
  return a.final || a.locals.has(v.cname) ? v.cname : undefined;
}

// The key of the variable or property that lv names, if the analysis tracks it
function targetKey(a: Analysis, lv: LValue): string | undefined {
  if (lv.k === "var") return varKey(a, lv.sym);
  if (lv.k === "prop" && lv.rep === "f64") return "." + lv.name;
  return undefined;
}

function targetRange(a: Analysis, lv: LValue): IntRange | undefined {
  const key = targetKey(a, lv);
  return key === undefined ? undefined : lookup(a, key);
}

// Records that the variable or property key may hold the values in r (any number when r is undefined)
function write(a: Analysis, key: string | undefined, r: IntRange | undefined): void {
  if (key === undefined || a.none.has(key)) return;
  if (r === undefined) {
    a.none.set(key, true);
    a.changed = true;
    return;
  }
  if (isEmpty(r)) return;
  const cur = a.ranges.get(key);
  if (cur !== undefined && r.lo >= cur.lo && r.hi <= cur.hi) return;
  a.changed = true;
  const growths = (a.growths.get(key) ?? 0) + 1;
  a.growths.set(key, growths);
  if (growths > GROWTH_LIMIT) {
    a.none.set(key, true);
    return;
  }
  a.ranges.set(key, cur === undefined ? r : { lo: Math.min(cur.lo, r.lo), hi: Math.max(cur.hi, r.hi) });
}

// A local variable or a parameter of the C function that the analysis can store in an int32_t: not a
// global, a cell or a variable of an arrow function that holds a captured value (these are not declared
// by a statement)
function declare(a: Analysis, v: VarSym): string | undefined {
  if (v.cell || v.global || repOfType(v.declared) !== "f64") return undefined;
  a.locals.set(v.cname, true);
  return v.cname;
}

function join(l: IntRange | undefined, r: IntRange | undefined): IntRange | undefined {
  if (l === undefined || r === undefined) return undefined;
  if (isEmpty(l)) return r;
  if (isEmpty(r)) return l;
  return { lo: Math.min(l.lo, r.lo), hi: Math.max(l.hi, r.hi) };
}

// The smallest number of the form 2^n - 1 that is at least x (x >= 0)
function bitMask(x: number): number {
  let m = 0;
  while (m < x) m = m * 2 + 1;
  return m;
}

// The range of `l op r` for operands with ranges l and r (undefined for any number)
function arith(op: string, l: IntRange | undefined, r: IntRange | undefined): IntRange | undefined {
  if (op === "&" || op === "|" || op === "^" || op === "<<" || op === ">>") {
    // ToInt32 makes any number an int32_t
    if ((l !== undefined && isEmpty(l)) || (r !== undefined && isEmpty(r))) return EMPTY;
    // The bits of a non-negative operand limit the result of &
    const maskL = l !== undefined && l.lo >= 0 ? l.hi : -1;
    const maskR = r !== undefined && r.lo >= 0 ? r.hi : -1;
    if (op === "&" && maskL >= 0 && maskR >= 0) return { lo: 0, hi: Math.min(maskL, maskR) };
    if (op === "&" && (maskL >= 0 || maskR >= 0)) return { lo: 0, hi: Math.max(maskL, maskR) };
    if ((op === "|" || op === "^") && maskL >= 0 && maskR >= 0) {
      return { lo: 0, hi: bitMask(Math.max(maskL, maskR)) };
    }
    return FULL;
  }
  if (l === undefined || r === undefined) return undefined;
  if (isEmpty(l) || isEmpty(r)) return EMPTY;
  if (op === "+") return fits(l.lo + r.lo, l.hi + r.hi);
  if (op === "-") return fits(l.lo - r.hi, l.hi - r.lo);
  // A product with a negative factor can be -0, which an int32_t cannot hold
  if (op === "*" && l.lo >= 0 && r.lo >= 0) return fits(l.lo * r.lo, l.hi * r.hi);
  // A remainder of a negative dividend can be -0, and a zero divisor gives NaN
  if (op === "%" && l.lo >= 0 && r.lo >= 1) return { lo: 0, hi: Math.min(l.hi, r.hi - 1) };
  return undefined;
}

function exprRange(a: Analysis, e: TExpr): IntRange | undefined {
  switch (e.k) {
    case "num":
      // -0 fails 1 / v > 0
      if (Math.floor(e.v) === e.v && e.v >= INT_MIN && e.v <= INT_MAX && (e.v !== 0 || 1 / e.v > 0)) {
        return { lo: e.v, hi: e.v };
      }
      return undefined;
    case "var": {
      const key = varKey(a, e.sym);
      const r = key === undefined ? undefined : lookup(a, key);
      if (r === undefined) return undefined;
      let out = r;
      for (const f of a.facts) {
        if (f.key === key) out = refine(out, f);
      }
      return out;
    }
    case "prop":
      return e.rep === "f64" ? lookup(a, "." + e.name) : undefined;
    case "arith":
      return arith(e.op, exprRange(a, e.l), exprRange(a, e.r));
    case "bitnot":
      return FULL;
    case "arrlen":
      return { lo: 0, hi: ARR_MAX_LEN };
    case "strlen":
      return { lo: 0, hi: STR_MAX_LEN };
    case "assign":
      return exprRange(a, e.value);
    case "compound":
      return arith(e.op, targetRange(a, e.target), exprRange(a, e.value));
    case "update": {
      const r = targetRange(a, e.target);
      if (!e.prefix) return r;
      return arith(e.op === "++" ? "+" : "-", r, { lo: 1, hi: 1 });
    }
    case "cond":
      return join(exprRange(a, e.then), exprRange(a, e.els));
    case "seq":
      return exprRange(a, e.then);
    case "cast":
      return exprRange(a, e.e);
    case "inline": {
      if (e.rep !== "f64") return undefined;
      let r: IntRange | undefined = EMPTY;
      for (const v of returned(e.body)) r = join(r, exprRange(a, v));
      return r;
    }
    default:
      return undefined;
  }
}

// The values of the return statements of body, outside the bodies of arrow functions and of inline
// nodes, which are expressions
function returned(body: TStmt[]): TExpr[] {
  const out: TExpr[] = [];
  addReturned(out, body);
  return out;
}

function addReturned(out: TExpr[], body: TStmt[]): void {
  for (const s of body) {
    if (s.k === "return" && s.e !== undefined) out.push(s.e);
    if (s.k === "if") {
      addReturned(out, s.then);
      addReturned(out, s.els);
    }
    if (s.k === "while" || s.k === "dowhile" || s.k === "forof" || s.k === "mapforof" || s.k === "block") {
      addReturned(out, s.body);
    }
    if (s.k === "for") {
      addReturned(out, s.init);
      addReturned(out, s.body);
    }
    if (s.k === "switch") {
      for (const b of s.bodies) addReturned(out, b);
    }
  }
}

// The range r of a variable limited to the values for which fact holds
function refine(r: IntRange, fact: Fact): IntRange {
  let lo = r.lo;
  let hi = r.hi;
  const v = fact.r;
  if (fact.op === "<" || fact.op === "<=") hi = Math.min(hi, fact.op === "<" ? v.hi - 1 : v.hi);
  if (fact.op === ">" || fact.op === ">=") lo = Math.max(lo, fact.op === ">" ? v.lo + 1 : v.lo);
  if (fact.op === "===") {
    lo = Math.max(lo, v.lo);
    hi = Math.min(hi, v.hi);
  }
  if (fact.op === "!==" && v.lo === v.hi) {
    if (lo === v.lo) lo += 1;
    if (hi === v.lo) hi -= 1;
  }
  return lo > hi ? EMPTY : { lo: lo, hi: hi };
}

// The comparison that holds when `l op r` fails. Both operands are integers where facts are used, so
// neither is NaN.
function negated(op: CmpOp): CmpOp {
  if (op === "<") return ">=";
  if (op === "<=") return ">";
  if (op === ">") return "<=";
  if (op === ">=") return "<";
  return op === "===" ? "!==" : "===";
}

// The comparison `r op' l` that is equivalent to `l op r`
function swapped(op: CmpOp): CmpOp {
  if (op === "<") return ">";
  if (op === "<=") return ">=";
  if (op === ">") return "<";
  if (op === ">=") return "<=";
  return op;
}

// Adds the facts that hold where cond has the value holds
function addFacts(a: Analysis, cond: TExpr, holds: boolean): void {
  if (cond.k === "not") {
    addFacts(a, cond.e, !holds);
  } else if ((cond.k === "and" && holds) || (cond.k === "or" && !holds)) {
    addFacts(a, cond.l, holds);
    addFacts(a, cond.r, holds);
  } else if (cond.k === "cmp") {
    const op = holds ? cond.op : negated(cond.op);
    addFact(a, cond.l, op, cond.r);
    addFact(a, cond.r, swapped(op), cond.l);
  }
}

function addFact(a: Analysis, x: TExpr, op: CmpOp, other: TExpr): void {
  if (x.k !== "var" || !a.locals.has(x.sym.cname) || a.assigned.has(x.sym.cname)) return;
  const r = exprRange(a, other);
  if (r !== undefined && !isEmpty(r)) a.facts.push({ key: x.sym.cname, op: op, r: r });
}

function dropFacts(a: Analysis, count: number): void {
  while (a.facts.length > count) a.facts.pop();
}

// Whether control leaves body at its end instead of reaching the statement after it
function jumps(body: TStmt[]): boolean {
  const last = body[body.length - 1];
  if (last === undefined) return false;
  const k = last.k;
  return k === "return" || k === "throw" || k === "throwobj" || k === "break" || k === "continue";
}

function stmts(a: Analysis, body: TStmt[]): void {
  stmtsWithUpdate(a, body, -1, undefined);
}

// Records the assignments in body, where the statement at index at, if counted is given, is the update
// of a counting loop with that range
function stmtsWithUpdate(
  a: Analysis,
  body: TStmt[],
  at: number,
  counted: { key: string; range: IntRange | undefined } | undefined,
): void {
  const count = a.facts.length;
  for (let i = 0; i < body.length; i++) {
    const s = body[i];
    if (s === undefined) continue;
    if (counted !== undefined && i === at) write(a, counted.key, counted.range);
    else stmt(a, s);
    if (s.k === "if" && jumps(s.then) !== jumps(s.els)) addFacts(a, s.cond, jumps(s.els));
  }
  dropFacts(a, count);
}

function stmt(a: Analysis, s: TStmt): void {
  switch (s.k) {
    case "decl": {
      const key = declare(a, s.sym);
      if (s.init !== undefined) {
        expr(a, s.init);
        write(a, key, exprRange(a, s.init));
      }
      return;
    }
    case "expr":
      expr(a, s.e);
      return;
    case "if": {
      expr(a, s.cond);
      const count = a.facts.length;
      addFacts(a, s.cond, true);
      stmts(a, s.then);
      dropFacts(a, count);
      addFacts(a, s.cond, false);
      stmts(a, s.els);
      dropFacts(a, count);
      return;
    }
    case "while": {
      expr(a, s.cond);
      // A statement of the body that updates the counter runs once in each iteration, as the update
      // of a for statement does
      let counted: { key: string; range: IntRange | undefined } | undefined = undefined;
      let at = -1;
      for (let i = 0; i < s.body.length && counted === undefined; i++) {
        const u = s.body[i];
        if (u === undefined || u.k !== "expr") continue;
        counted = countedUpdate(a, s.cond, u.e, s.body.slice(0, i).concat(s.body.slice(i + 1)));
        at = i;
      }
      stmtsWithUpdate(a, s.body, at, counted);
      return;
    }
    case "dowhile":
      expr(a, s.cond);
      stmts(a, s.body);
      return;
    case "for": {
      stmts(a, s.init);
      if (s.cond !== undefined) expr(a, s.cond);
      stmts(a, s.body);
      const update = s.update;
      if (update === undefined) return;
      const counted = countedUpdate(a, s.cond, update, s.body);
      if (counted === undefined) expr(a, update);
      else write(a, counted.key, counted.range);
      return;
    }
    case "forof":
    case "mapforof":
      expr(a, s.iter);
      stmts(a, s.body);
      return;
    case "throw":
      if (s.message !== undefined) expr(a, s.message);
      return;
    case "throwobj":
      expr(a, s.e);
      return;
    case "return":
      if (s.e !== undefined) expr(a, s.e);
      return;
    case "break":
    case "continue":
      return;
    case "block":
      stmts(a, s.body);
      return;
    case "switch": {
      const key = declare(a, s.sym);
      expr(a, s.init);
      write(a, key, exprRange(a, s.init));
      for (const t of s.tests) {
        if (t !== undefined) expr(a, t);
      }
      for (const b of s.bodies) stmts(a, b);
      return;
    }
  }
}

// For the update of a counting loop `for (...; i < bound; i += c)` (or `<=`, or `>` and `>=` with
// `i -= c`, or ++ and --) that is the only assignment to i in the condition and the body (the other
// statements of the body of a while statement): i and the range of its updated value, which the
// condition limits. The step c is a literal or a variable whose range has the sign of the direction.
function countedUpdate(
  a: Analysis,
  cond: TExpr | undefined,
  update: TExpr,
  body: TStmt[],
): { key: string; range: IntRange | undefined } | undefined {
  let target: LValue | undefined = undefined;
  let step: IntRange | undefined = undefined;
  if (update.k === "update") {
    target = update.target;
    step = update.op === "++" ? { lo: 1, hi: 1 } : { lo: -1, hi: -1 };
  } else if (update.k === "compound" && (update.op === "+" || update.op === "-")) {
    // A literal or a variable as the step cannot assign the counter
    const c = update.value;
    const r = c.k === "num" || c.k === "var" ? exprRange(a, c) : undefined;
    if (r === undefined) return undefined;
    target = update.target;
    step = update.op === "+" ? r : { lo: -r.hi, hi: -r.lo };
  }
  if (target === undefined || target.k !== "var" || cond === undefined || cond.k !== "cmp") return undefined;
  const key = varKey(a, target.sym);
  const l = cond.l;
  if (key === undefined || step === undefined || l.k !== "var" || l.sym.cname !== key) return undefined;
  if (isEmpty(step)) return { key: key, range: EMPTY };
  const up = step.lo >= 0 && (cond.op === "<" || cond.op === "<=");
  const down = step.hi <= 0 && (cond.op === ">" || cond.op === ">=");
  if (!up && !down) return undefined;
  const checked: TExpr[] = [cond];
  for (const x of exprsOfStmts(body)) checked.push(x);
  for (const x of checked) {
    if ((x.k === "assign" || x.k === "compound" || x.k === "update") && x.target.k === "var") {
      if (x.target.sym.cname === key) return undefined;
    }
  }
  const bound = exprRange(a, cond.r);
  const cur = lookup(a, key);
  if (bound === undefined || cur === undefined) return { key: key, range: undefined };
  if (isEmpty(bound) || isEmpty(cur)) return { key: key, range: EMPTY };
  // Before the update, cur.lo <= i < bound.hi (or <= for <=), and the reverse for a decreasing loop
  if (up) return { key: key, range: fits(cur.lo + step.lo, bound.hi - (cond.op === "<" ? 1 : 0) + step.hi) };
  return { key: key, range: fits(bound.lo + (cond.op === ">" ? 1 : 0) + step.lo, cur.hi + step.hi) };
}

function exprs(a: Analysis, es: TExpr[]): void {
  for (const e of es) expr(a, e);
}

// Records that each function of fns is called with args, which start at its parameter first
function passArgs(a: Analysis, fns: FuncSym[], args: TExpr[], first: number): void {
  for (const fn of fns) {
    for (let i = 0; i < args.length; i++) {
      const p = fn.params[first + i];
      const arg = args[i];
      if (p !== undefined && arg !== undefined) write(a, varKey(a, p), exprRange(a, arg));
    }
  }
}

function lvalue(a: Analysis, lv: LValue): void {
  if (lv.k === "prop") expr(a, lv.obj);
  if (lv.k === "elem") {
    expr(a, lv.arr);
    expr(a, lv.index);
  }
  if (lv.k === "arrlen") expr(a, lv.arr);
}

// Records the assignments in e
function expr(a: Analysis, e: TExpr): void {
  switch (e.k) {
    case "assign":
      lvalue(a, e.target);
      expr(a, e.value);
      write(a, targetKey(a, e.target), exprRange(a, e.value));
      return;
    case "compound":
    case "update":
      lvalue(a, e.target);
      if (e.k === "compound") expr(a, e.value);
      write(a, targetKey(a, e.target), exprRange(a, e));
      return;
    case "append":
      lvalue(a, e.target);
      expr(a, e.value);
      return;
    case "objlit":
      for (const init of e.inits) {
        expr(a, init.value);
        const f = e.layout.fields[init.field];
        if (f !== undefined && f.rep === "f64") write(a, "." + f.name, exprRange(a, init.value));
      }
      return;
    case "inline":
      for (let i = 0; i < e.args.length; i++) {
        const arg = e.args[i];
        const p = e.params[i];
        if (arg === undefined) continue;
        expr(a, arg);
        if (p !== undefined) write(a, declare(a, p), exprRange(a, arg));
      }
      stmts(a, e.body);
      return;
    case "closure":
      // The variables that hold the captured values in the arrow function are copied from the function
      // value, which stores doubles
      for (const v of e.fn.env ?? []) a.none.set(v.cname, true);
      exprs(a, e.caps);
      stmts(a, e.body);
      return;
    case "num":
    case "bool":
    case "str":
    case "undef":
    case "null":
    case "var":
      return;
    case "neg":
    case "bitnot":
    case "not":
    case "isundef":
    case "isnull":
    case "truthy":
    case "box":
    case "unbox":
    case "typeof":
    case "typeis":
    case "cast":
    case "tostr":
    case "strlen":
    case "arrlen":
      expr(a, e.e);
      return;
    case "arith":
    case "cmp":
    case "logical":
    case "coalesce":
    case "concat":
    case "and":
    case "or":
      expr(a, e.l);
      expr(a, e.r);
      return;
    case "seq":
      expr(a, e.first);
      expr(a, e.then);
      return;
    case "strfn":
    case "arrfn":
    case "mapfn":
    case "math":
    case "log":
      exprs(a, e.args);
      return;
    case "call":
      exprs(a, e.args);
      passArgs(a, [e.fn], e.args, 0);
      return;
    case "method": {
      exprs(a, e.args);
      const slot = e.fn.vslot;
      const fns = e.direct !== undefined
        ? [e.direct]
        : slot === undefined
        ? undefined
        : a.slots.get(slot.root.cname);
      if (fns !== undefined) passArgs(a, fns, e.args, 0);
      // A receiver of an instance of a generic class can refer to an object of another instance, whose
      // methods are not in the slot of e.fn
      if (e.direct === undefined) passArgs(a, createdTargets(e.fn, e.cls, a.created) ?? [], e.args, 0);
      return;
    }
    case "new":
      exprs(a, e.args);
      // The constructor's first parameter is the new object
      if (e.init !== undefined) passArgs(a, [e.init], e.args, 1);
      return;
    case "arrlit":
      exprs(a, e.elems);
      return;
    case "newarr":
      expr(a, e.len);
      return;
    case "index":
      expr(a, e.arr);
      expr(a, e.index);
      return;
    case "push":
      expr(a, e.arr);
      expr(a, e.value);
      return;
    case "prop":
      expr(a, e.obj);
      return;
    case "cond":
      expr(a, e.cond);
      expr(a, e.then);
      expr(a, e.els);
      return;
    case "fcall":
      expr(a, e.f);
      exprs(a, e.args);
      return;
    case "foreach":
      expr(a, e.arr);
      expr(a, e.f);
      return;
  }
}
