interface Point {
  x: number;
  y: number;
}
type Named = { name: string; at: Point; tags: string[] };
type Num = Count;
type Count = number;
interface Node {
  value: Num;
  next: Node | undefined;
}

function len(p: Point): number {
  return Math.sqrt(p.x * p.x + p.y * p.y);
}
function getX(o: { x: number }): number {
  return o.x;
}
function setX(o: { x: number }, v: number): void {
  o.x = v;
}
function sum(n: Node | undefined): number {
  let s = 0;
  let cur = n;
  while (cur !== undefined) {
    s += cur.value;
    cur = cur.next;
  }
  return s;
}
function push(n: Node | undefined, v: number): Node {
  return { value: v, next: n };
}

const p: Point = { y: 4, x: 3 };
console.log(p.x, p.y, len(p));
const q = { label: "q", y: 2, x: 1 };
console.log(getX(q), getX(p), len(q), q.label);
setX(q, 10);
setX(p, 6);
console.log(q.x, p.x);

p.y += 2;
p.x++;
console.log(p.x, p.y, ++p.y, p.y--, p.y);
const counter = { calls: 0, trace: "" };
function pick(o: Point): Point {
  counter.calls += 1;
  return o;
}
pick(p).x *= 2;
pick(p).x--;
console.log(p.x, counter.calls);

const n: Named = { name: "a", at: p, tags: [] };
n.tags.push("t");
n.name += "b";
n.at.x = 0;
console.log(n.tags.length, n.name, p.x, n.at === p, n.at !== q, typeof n.at);

let list: Node | undefined = undefined;
for (let i = 1; i <= 4; i++) list = push(list, i);
console.log(sum(list), sum(undefined));
if (list !== undefined) {
  list.value = 100;
  console.log(sum(list), list.next === undefined);
}

const pts: Point[] = [p, { x: 1, y: 1 }];
pts.push({ x: 2, y: 2 });
let total = 0;
for (const pt of pts) total += pt.x + pt.y;
console.log(total, pts.length);
const maybe: Point | undefined = pts[5];
console.log(maybe === undefined, typeof pts[0], pts[0] === p, pts[1] === p);
const first = pts[0] ?? { x: 9, y: 9 };
const missing = pts[3] ?? { x: 9, y: 9 };
console.log(first.x, missing.x);

const u: unknown = p;
console.log(typeof u, typeof { a: 1 });

const o = { b: (counter.trace += "b").length, a: (counter.trace += "a").length };
console.log(o.a, o.b, counter.trace);
function log(s: string, r: Point): Point {
  counter.trace += s;
  return r;
}
log("o", p).x = log("v", q).x;
console.log(p.x, counter.trace);

const box = { v: 1 };
if (box.v === 1) {
  box.v = 2;
  console.log(box.v === 2, typeof box.v);
}

function flags(on: boolean, extra: unknown): { on: boolean; extra: unknown; count: number } {
  const count = 2;
  return { on, extra, count };
}
const f = flags(true, "s");
f.on = !f.on;
console.log(f.on, typeof f.extra, f.count);

interface Chain {
  next: Chain | undefined;
  n: number;
}
interface Link {
  n: number;
  next: Link | undefined;
}
function depth(c: Chain | undefined): number {
  let d = 0;
  let cur = c;
  while (cur !== undefined) {
    d += cur.n;
    cur = cur.next;
  }
  return d;
}
const link: Link = { n: 1, next: { n: 2, next: undefined } };
console.log(depth(link));

function describe(v: Point | undefined): string {
  if (typeof v === "object") return "point " + v.x;
  return "none";
}
console.log(describe(p) + ", " + describe(undefined));
