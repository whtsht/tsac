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
function depthRead(b: Box, n: number): number {
  const zero = (): number => 0;
  return n === 0 ? b.v + zero() : depthRead(b, n - 1);
}
function depthStore(b: Box, n: number): number {
  const zero = (): number => 0;
  return n === 0 ? store(b) + zero() : depthStore(b, n - 1);
}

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
