// Values passed to functions that are not inlined. A function that only reads the properties of a
// parameter lets the caller keep the argument in its frame; one that stores, returns or passes on the
// parameter does not. Each function creates a function value, so that it is not inlined. Values that
// were wrongly kept in a frame would be overwritten by the next iteration of the loop.

class Box {
  v: number;
  constructor(v: number) {
    this.v = v;
  }
}

const kept: Box[] = [];
const holder = { last: new Box(-1) };

function read(b: Box): number {
  const zero = (): number => 0;
  return b.v + zero();
}
function store(b: Box): number {
  const zero = (): number => 0;
  kept.push(b);
  return zero();
}
function remember(b: Box): number {
  const zero = (): number => 0;
  holder.last = b;
  return zero();
}
function same(b: Box): Box {
  const zero = (): number => 0;
  zero();
  return b;
}
function forward(b: Box): number {
  const zero = (): number => 0;
  return store(b) + zero();
}
// Recursion that only reads, and recursion that stores at the end
function depthRead(b: Box, n: number): number {
  const zero = (): number => 0;
  return n === 0 ? b.v + zero() : depthRead(b, n - 1);
}
function depthStore(b: Box, n: number): number {
  const zero = (): number => 0;
  return n === 0 ? store(b) + zero() : depthStore(b, n - 1);
}

// A virtual call lets the argument escape when one method of the slot stores it
class Sink {
  take(b: Box): number {
    const zero = (): number => 0;
    return b.v + zero();
  }
}
class KeepingSink extends Sink {
  override take(b: Box): number {
    const zero = (): number => 0;
    kept.push(b);
    return zero();
  }
}
const sinks: Sink[] = [new Sink(), new KeepingSink()];

// A constructor that is not inlined and stores the new instance
const nodes: Node[] = [];
class Node {
  v: number;
  constructor(v: number) {
    const zero = (): number => 0;
    this.v = v + zero();
    nodes.push(this);
  }
}

let sum = 0;
const returned: Box[] = [];
for (let i = 0; i < 4; i++) {
  sum += read(new Box(i));
  store(new Box(10 + i));
  remember(new Box(20 + i));
  returned.push(same(new Box(30 + i)));
  forward(new Box(40 + i));
  sum += depthRead(new Box(50 + i), 3);
  depthStore(new Box(60 + i), 3);
  for (const s of sinks) s.take(new Box(70 + i));
  new Node(80 + i);
}
const vs: string[] = [];
for (const b of kept) vs.push("" + b.v);
for (const b of returned) vs.push("" + b.v);
for (const n of nodes) vs.push("" + n.v);
console.log("sum", sum, "last", holder.last.v);
console.log("kept", vs.join(","));
