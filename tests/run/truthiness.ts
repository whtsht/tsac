// Conditions that are not booleans are converted with ToBoolean: 0, -0, NaN, "", null and undefined
// are false, and arrays, objects and maps are true. `&&` and `||` give one of their operands.
interface Node {
  value: number;
  left: Node | null;
}

function show(x: number | string | boolean | null | undefined): string {
  if (x) return "truthy";
  return "falsy";
}
const xs: (number | string | boolean | null | undefined)[] = [
  0,
  -0,
  0 / 0,
  1,
  -1,
  "",
  "a",
  "0",
  true,
  false,
  null,
  undefined,
];
let line = "";
for (const x of xs) line += show(x) + " ";
console.log(line);

const n = 0;
const s = "";
console.log(n ? "y" : "n", s ? "y" : "n", !n, !s, !!"x", !(0 / 0));

const tree: Node = { value: 1, left: { value: 2, left: { value: 3, left: null } } };
let cur: Node | null = tree;
let depth = 0;
while (cur) {
  depth += cur.value;
  cur = cur.left;
}
console.log(depth);

const flags: (boolean | undefined)[] = [true, undefined, false];
for (let i = 0; i < 4; i++) {
  if (flags[i]) console.log("flag", i);
}

// && and || give an operand, which keeps its type
function rowColumn(
  a: boolean | undefined,
  b: boolean | undefined,
  c: boolean | undefined,
): boolean | undefined {
  return a && b && c;
}
console.log(rowColumn(true, true, true), rowColumn(true, undefined, true), rowColumn(false, true, true));
const name: string | undefined = undefined;
console.log("name:", name || "anonymous", "" || 0, 5 && "five", 0 && "zero", null || undefined);
const top: Node | null | undefined = tree.left;
if (top && top.value >= 2) console.log("top", top.value);
function find(): Node | null | undefined {
  return null;
}
const none = find();
if (none && none.value >= 2) console.log("unreachable");
if (!none) console.log("none");

const order: string[] = [];
function f(v: number, label: string): number {
  order.push(label);
  return v;
}
const r1 = f(0, "a") && f(1, "b");
const r2 = f(2, "c") || f(3, "d");
const r3 = f(0, "e") || f(4, "f");
console.log("order:", r1, r2, r3, order.join(","));
let count = 3;
for (; count; count--) line = "";
console.log(count);
const arr: number[] = [];
const map = new Map<string, number>();
console.log(arr ? "arr" : "", map ? "map" : "", arr.length ? "nonempty" : "empty");

// The left operand is tested before it is converted to the type of the result, which excludes its
// falsy values
class Leaf {
  v: number;
  constructor(v: number) {
    this.v = v;
  }
}
function pick(a: Leaf | undefined, b: Leaf): Leaf {
  return a || b;
}
function label(s: string | null, fallback: string): string {
  return s || fallback;
}
console.log(
  pick(undefined, new Leaf(2)).v,
  pick(new Leaf(1), new Leaf(2)).v,
  label(null, "f"),
  label("", "e"),
  label("s", "f"),
);
