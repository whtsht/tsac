// undefined, T | undefined, equality with undefined and the ?? operator.
function find(a: number[], x: number): number | undefined {
  let i = 0;
  for (const v of a) {
    if (v === x) return i;
    i += 1;
  }
  return undefined;
}
function firstWord(s: string): string | undefined {
  if (s.length === 0) return;
  return s;
}
function maybe(b: boolean): number | undefined {
  if (b) return 7;
}
function show(x: number | undefined): string {
  if (x === undefined) return "none";
  return "some " + (x + 1);
}

const a = [10, 20, 30];
console.log(find(a, 20), find(a, 5), firstWord(""), firstWord("w"), maybe(true), maybe(false));
console.log("show", show(find(a, 30)), show(undefined), show(-0));

// Narrowing by equality and by assignment
let n: number | undefined = undefined;
console.log(n, n === undefined, n !== undefined);
n = 5;
const sum: number = n + 1;
console.log(sum, n === 5, n === undefined);
n = find(a, 10);
if (n !== undefined) console.log("found at", n * 2);
let s: string | undefined = "abc";
if (s !== undefined) console.log(s.length, s.charCodeAt(0));
s = firstWord("");
console.log("concat", "[" + s + "]", s + "!", 1 + "" + s);

// ?? evaluates the right operand only when the left operand is undefined
function side(label: string, v: number): number {
  console.log("side", label);
  return v;
}
console.log(find(a, 10) ?? side("a", -1), find(a, 99) ?? side("b", -1));
const d = firstWord("") ?? firstWord("") ?? "default";
console.log("d", d, d.length);
const e: number | undefined = maybe(false) ?? maybe(true);
console.log(e);
const arr: number[] | undefined = undefined;
const len = (arr ?? [1, 2]).length;
console.log(len);
let flag: boolean | undefined = undefined;
if (flag ?? true) console.log("default true");
flag = false;
if (!(flag ?? true)) console.log("false kept");
let m: number | undefined = undefined;
m ?? (m = 3);
console.log(m * 2);

// Arrays with union element types
const holes: (number | undefined)[] = [1, undefined, 3];
holes.push(undefined);
holes.push(-0);
let defined = 0;
for (const h of holes) {
  console.log(h);
  if (h !== undefined) defined += h;
}
console.log(defined, holes.length);
const mixed = [1, "two", true, undefined];
for (const x of mixed) console.log("mixed", x, x === "two", x === 1);
const nested: (string[] | undefined)[] = [["a"], undefined];
for (const x of nested) console.log(x === undefined);

// Comparisons between a tagged value and an unboxed value
function pick(i: number): number | string | undefined {
  if (i === 0) return "x";
  if (i === 1) return 7;
}
const t = pick(0);
const u = pick(1);
console.log(t === "x", u === 7, u === "7", t !== u, t === pick(0), pick(2) === pick(3));
const z = -0;
const zb: number | undefined = z;
console.log(zb, "" + zb, zb === 0);

// The right operand of ?? takes the left operand's type as its contextual type
function lengthOf(a: number[] | undefined): number {
  const b = a ?? [];
  let c = a ?? [];
  c.push(1);
  return b.length + c.length;
}
console.log(lengthOf(undefined), lengthOf([5, 6]));
