// A recursive generic type alias in the signature of a generic function or method is instantiated with
// its cycle kept. zelk does not infer a type argument from an object literal type, so some calls give it.
type List<T> = { value: T; next: List<T> } | null;

function len<T>(l: List<T>): number {
  let n = 0;
  let c = l;
  while (c !== null) {
    n += 1;
    c = c.next;
  }
  return n;
}
function cons<T>(v: T, l: List<T>): List<T> {
  return { value: v, next: l };
}
function first<T>(l: List<T>, d: T): T {
  return l === null ? d : l.value;
}

const a: List<number> = cons(1, cons(2, null));
console.log(len<number>(a), first(a, 0));
const b = cons("x", null);
console.log(len<string>(b), first(b, "d"));

class Stack<T> {
  top: List<T> = null;
  push(v: T): void {
    this.top = { value: v, next: this.top };
  }
  map<U>(l: List<T>, f: (v: T) => U): List<U> {
    return l === null ? null : { value: f(l.value), next: this.map(l.next, f) };
  }
}

const s = new Stack<number>();
s.push(1);
s.push(2);
const m = s.map<string>(s.top, (v) => "n" + v);
console.log(len<string>(m), first(m, ""), m === null || m.next === null ? "" : m.next.value);

type Tree<T> = { value: T; kids: Forest<T> };
type Forest<T> = { tree: Tree<T>; rest: Forest<T> } | null;

function size<T>(t: Tree<T>): number {
  let n = 1;
  let f = t.kids;
  while (f !== null) {
    n += size(f.tree);
    f = f.rest;
  }
  return n;
}
function leaf<T>(v: T): Tree<T> {
  return { value: v, kids: null };
}

const t: Tree<string> = { value: "r", kids: { tree: leaf("a"), rest: { tree: leaf("b"), rest: null } } };
console.log(size(t), t.kids === null ? "" : t.kids.tree.value);

type Ping<T> = { v: T; pong: Pong<T> } | null;
type Pong<T> = { w: T; ping: Ping<T> } | null;

function pings<T>(p: Ping<T>): T[] {
  const out: T[] = [];
  let c = p;
  while (c !== null && c.pong !== null) {
    out.push(c.v);
    out.push(c.pong.w);
    c = c.pong.ping;
  }
  return out;
}
function ping<T>(v: T, w: T, rest: Ping<T>): Ping<T> {
  return { v: v, pong: { w: w, ping: rest } };
}

const ps = pings<number>(ping(1, 2, ping(3, 4, null)));
console.log(ps.length, ps[0], ps[3]);
