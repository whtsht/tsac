// Discriminated unions: literal types, property reads on unions of object types (looked up through
// the shape), narrowing by a discriminant property with ===, !==, aliased conditions and switch,
// object literals whose member is selected by a discriminant, recursive unions of anonymous object
// types, and switch statements (clause groups, fallthrough, default in any position, break, continue,
// exhaustiveness).
type Expr =
  | { kind: "num"; value: number }
  | { kind: "neg"; e: Expr }
  | { kind: "add"; l: Expr; r: Expr };

function evaluate(e: Expr): number {
  switch (e.kind) {
    case "num":
      return e.value;
    case "neg":
      return -evaluate(e.e);
    case "add":
      return evaluate(e.l) + evaluate(e.r);
  }
}

function show(e: Expr): string {
  if (e.kind === "num") return "" + e.value;
  if (e.kind !== "add") return "-" + show(e.e);
  return "(" + show(e.l) + " + " + show(e.r) + ")";
}

const tree: Expr = {
  kind: "add",
  l: { kind: "num", value: 2 },
  r: { kind: "neg", e: { kind: "num", value: 5 } },
};
console.log("tree", show(tree), evaluate(tree));

interface Circle {
  kind: "circle";
  r: number;
  label: string;
}
interface Rect {
  label: string;
  kind: "rect";
  w: number;
  h: number;
}
type Shape = Circle | Rect;

function area(s: Shape): number {
  const isCircle = s.kind === "circle";
  if (isCircle) return 3 * s.r * s.r;
  return s.w * s.h;
}
function rename(s: Shape, label: string): void {
  // label has the same type in both members, so it can be written through the union
  s.label = label;
}
const shapes: Shape[] = [{ kind: "circle", r: 2, label: "c" }, { label: "r", kind: "rect", w: 3, h: 4 }];
for (const s of shapes) {
  rename(s, s.label + "!");
  console.log(s.kind, s.label, area(s));
}

// Literal types in annotations
type Dir = "up" | "down" | -1 | 0 | true;
function code(d: Dir): number {
  switch (d) {
    case "up":
      return 1;
    case "down":
      return 2;
    case -1:
    case 0:
      return 3;
    case true:
      return 4;
  }
}
console.log(code("up"), code("down"), code(-1), code(0), code(true));

// Fallthrough, default in the middle, break and continue inside a loop
function classify(n: number): string {
  let out = "";
  switch (n % 4) {
    case 0:
      out += "zero ";
    case 1:
      out += "one-or-fall ";
      break;
    default:
      out += "other ";
    case 3:
      out += "three-or-fall";
  }
  return out;
}
for (let i = 0; i < 5; i++) console.log(i, classify(i));

let total = 0;
for (let i = 0; i < 6; i++) {
  switch (i) {
    case 2:
      continue;
    case 4:
      break;
    default:
      total += i;
  }
  total += 100;
}
console.log(total);

// The case expressions are compared in clause order, also when the default clause comes first
function pick(s: string): number {
  switch (s) {
    default:
      return 0;
    case "a":
      return 1;
    case "b":
      return 2;
  }
}
console.log(pick("a"), pick("b"), pick("c"));

// A switch without a matching case and without a default clause continues after the switch
function maybe(n: number): number {
  switch (n) {
    case 1:
      return 10;
  }
  return n;
}
console.log(maybe(1), maybe(2));

// Narrowing in clauses: the default clause excludes the unit types of the cases
type Token = { t: "num"; v: number } | { t: "op"; op: string } | { t: "end" };
function describe(k: Token): string {
  switch (k.t) {
    case "end":
      return "end";
    default:
      if (k.t === "num") return "num " + k.v;
      return "op " + k.op;
  }
}
const tokens: Token[] = [{ t: "num", v: 7 }, { t: "op", op: "+" }, { t: "end" }];
for (const k of tokens) console.log(describe(k));

// A discriminant read after a call is still the discriminant of the narrowed member
function touch(k: Token): void {
  if (k.t === "op") k.op = k.op + k.op;
}
function afterCall(k: Token): string {
  if (k.t === "op") {
    touch(k);
    return k.t + " " + k.op;
  }
  return k.t;
}
console.log("after call", afterCall({ t: "op", op: "*" }), afterCall({ t: "end" }));

// A union with a member that is not an object: the property is read after the narrowing
function size(x: Shape | undefined): number {
  if (x === undefined) return 0;
  if (x.kind === "rect") return x.w;
  return x.r;
}
console.log(size(undefined), size({ kind: "rect", w: 5, h: 1, label: "" }));
