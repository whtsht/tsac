// Element access a[i]: the result is undefined when a has no element at i (noUncheckedIndexedAccess
// gives the type T | undefined); conditions on a[i] narrow it as in tsc.
const a = [10, 20, 30];
console.log(a[0], a[2], a[3], a[-1], a[1.5], a[-0], a[0 / 0], a[1e21]);
const xs = [[1, 2], [3]];
console.log(typeof xs[0], typeof xs[2]);

function sum(a: number[]): number {
  let s = 0;
  let i = 0;
  while (true) {
    const x = a[i];
    if (x === undefined) break;
    s += x;
    i += 1;
  }
  return s;
}
console.log(sum([1, 2, 3, 4]));

// Narrowing by a numeric literal, a constant with a literal type, a parameter and an unassigned let
function first(a: number[]): number {
  if (a[0] !== undefined) return a[0] + 1;
  return -1;
}
function viaConst(a: number[]): number {
  const i = 1;
  const j: number = 1;
  if (a[i] !== undefined) return a[1] * a[j];
  return -1;
}
function viaParam(a: number[], i: number): number {
  if (a[i] === undefined) return -1;
  return a[i];
}
function viaLet(a: string[], n: number): number {
  let i = n;
  if (a[i] !== undefined) return a[i].length;
  return -1;
}
console.log(first([5]), first([]), viaConst([2, 3]), viaConst([2]), viaParam([4, 5], 1), viaParam([4], 1));
console.log(viaLet(["abc", "de"], 1), viaLet([], 0), viaParam([7], 0.5), viaParam([7], -0));

// Nested elements, typeof and ??
function corner(m: number[][]): number {
  if (m[0] !== undefined && m[0][1] !== undefined) return m[0][1];
  return -1;
}
console.log(corner([[1, 2]]), corner([[1]]), corner([]));
function describe(a: (number | string)[], i: number): string {
  if (typeof a[i] === "string") return "string of length " + a[i].length;
  if (typeof a[i] === "number") return "number " + (a[i] + 1);
  return "missing";
}
console.log("describe:", describe([1, "ab"], 0), describe([1, "ab"], 1), describe([1, "ab"], 2));
function orZero(a: number[], i: number): number {
  return a[i] ?? 0;
}
console.log(orZero([3], 0), orZero([3], 1));

// Elements of other types
const flags = [true, false];
const words = ["x", "yz"];
const maybe: (number | undefined)[] = [undefined, 1];
const anything: unknown[] = ["s", 2];
console.log(flags[1], words[1], maybe[0], maybe[1], maybe[2], typeof anything[0], typeof anything[5]);
if (words[1] !== undefined) console.log(words[1].length);
if (maybe[1] !== undefined) console.log(maybe[1] * 2);
if (typeof anything[1] === "number") console.log(anything[1] + 1);

// The array is evaluated before the index
function order(): string {
  let calls = "";
  // Evaluating the index first would give calls "a" and v 1
  const v = [(calls = "a").length, 2][(calls = calls + "i").length - 1];
  return calls + " " + v;
}
console.log(order());

// An element that exists stays readable after a push; a new array discards the narrowing
const grow: number[] = [];
grow.push(1);
if (grow[0] !== undefined) {
  grow.push(2);
  console.log(grow[0], grow[1]);
}
let other = [1];
if (other[0] !== undefined) {
  other = [];
  console.log(other[0]);
}

// tsc keeps the type undefined for grow2[0] after the push; comparisons and typeof read the element
// at run time
const grow2: number[] = [];
if (grow2[0] === undefined) {
  grow2.push(5);
  console.log(grow2[0] === undefined, typeof grow2[0]);
}
