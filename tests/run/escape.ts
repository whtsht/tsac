// Objects and function values that the optimizer keeps in the frame of a function, and the ones that it
// must allocate on the heap because they outlive the frame or a loop iteration

class Pt {
  x: number;
  y: number;
  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }
  plus(o: Pt): Pt {
    return new Pt(this.x + o.x, this.y + o.y);
  }
}

class Opt {
  v: number | undefined;
  constructor(set: boolean) {
    if (set) this.v = 1;
  }
}

class Acc {
  n: number;
  constructor() {
    this.n = 0;
  }
}

function each(xs: number[], f: (x: number) => void): void {
  for (const x of xs) f(x);
}

// cur stays in one iteration, but prev keeps the previous iteration's object
function previous(): number {
  let prev = new Pt(0, 0);
  let sum = 0;
  for (let i = 1; i <= 3; i++) {
    const cur = new Pt(i, i * 10);
    sum += cur.x + prev.y;
    prev = cur;
  }
  return sum + prev.x;
}

// best is declared outside the inner loop, which allocates the objects
function bestOf(rows: number[][]): number {
  let total = 0;
  for (const row of rows) {
    let best: Pt | null = null;
    for (const v of row) {
      const p = new Pt(v, -v);
      if (best === null || p.x > best.x) best = p;
    }
    if (best !== null) total += best.x * 100 + best.y;
  }
  return total;
}

function chain(a: Pt, b: Pt): number {
  return a.plus(b).plus(b).x;
}

function pick(flag: boolean): number {
  const p = flag ? new Pt(1, 2) : new Pt(3, 4);
  return p.x + p.y;
}

function literal(n: number): number {
  const o = { a: n, b: n * 2 };
  return o.a + o.b;
}

function unset(set: boolean): string {
  const o = new Opt(set);
  return o.v === undefined ? "undefined" : "" + o.v;
}

function total(xs: number[], k: number): number {
  const acc = new Acc();
  each(xs, (x) => {
    acc.n += x * k;
  });
  xs.forEach((x) => {
    acc.n += x;
  });
  return acc.n;
}

function returned(x: number): Pt {
  return new Pt(x, x);
}

function stored(xs: Pt[], x: number): void {
  const p = new Pt(x, x + 1);
  xs.push(p);
}

function adder(k: number): (x: number) => number {
  return (x) => x + k;
}

function collect(): Pt[] {
  const xs: Pt[] = [];
  for (let i = 0; i < 3; i++) stored(xs, i);
  return xs;
}

console.log(previous(), bestOf([[1, 3, 2], [5, 4]]));
console.log(chain(new Pt(1, 2), new Pt(10, 20)), pick(true), pick(false));
console.log(literal(4), unset(true), unset(false));
console.log(total([1, 2, 3], 10));
const r = returned(7);
const xs = collect();
console.log(r.x, xs.length, adder(5)(1), adder(6)(1));
