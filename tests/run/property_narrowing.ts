// Narrowed properties and elements below properties are read while no call to a user-defined
// function and no write to a property with the same name has happened since the narrowing
interface Leaf {
  v: number;
}
interface Tree {
  leaf: Leaf | undefined;
  name: string | undefined;
  size: number | string;
  items: number[];
}
interface Node {
  v: number;
  next: Node | undefined;
}
interface Outer {
  inner: Inner | undefined;
}
interface Inner {
  n: number | undefined;
}

function clear(t: Tree): void {
  t.leaf = undefined;
}

function show(t: Tree): void {
  if (t.leaf !== undefined) {
    console.log(t.leaf.v);
    t.leaf.v = 2;
    console.log(t.leaf.v + 1);
    t.name = "b";
    console.log(t.leaf.v * 10);
  }
}

const t: Tree = { leaf: { v: 1 }, name: "a", size: 3, items: [3] };
show(t);
if (t.leaf !== undefined && t.leaf.v > 0) console.log("positive");
t.leaf = { v: 5 };
console.log(t.leaf.v);
clear(t);
console.log(t.leaf === undefined);
if (t.leaf === undefined) {
  console.log("empty");
} else {
  console.log(t.leaf.v);
}

if (typeof t.name === "string") console.log(t.name.length, t.name + "!");
if (typeof t.size === "number") console.log(t.size * 2);
t.size = "big";
if (typeof t.size === "string") console.log(t.size.length);
t.name = undefined;
console.log(t.name ?? "none");

if (t.items[0] !== undefined) {
  console.log(t.items[0] + 1);
  t.items.push(4);
  console.log(t.items[0] * 2);
}

t.leaf = { v: 7 };
const leaf = t.leaf;
if (leaf !== undefined) {
  clear(t);
  console.log(leaf.v);
}

let cur: Node = { v: 1, next: { v: 2, next: { v: 3, next: undefined } } };
let sum = 0;
while (cur.next !== undefined) {
  sum += cur.v;
  cur = cur.next;
}
console.log(sum + cur.v);

const o: Outer = { inner: { n: 4 } };
if (o.inner !== undefined && o.inner.n !== undefined) console.log(o.inner.n + 1);
if (o.inner !== undefined) {
  o.inner.n = undefined;
  console.log(o.inner.n === undefined);
  o.inner = { n: 9 };
  if (o.inner.n !== undefined) console.log(o.inner.n);
}
