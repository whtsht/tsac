interface Box<T = number> {
  value: T;
}
type Pair<A, B = A> = { first: A; second: B };
class Cell<T = string> {
  v: T;
  constructor(v: T) {
    this.v = v;
  }
}
interface Chain<A extends string = "x", B = A> {
  a: A;
  b: B;
}

function first<T = number>(x: T | undefined, y: T): T {
  return x === undefined ? y : x;
}
function make<T extends number = 5>(xs: T[]): T[] {
  return xs;
}

const b: Box = { value: 1 };
const bs: Box<string> = { value: "s" };
const p: Pair<number> = { first: 1, second: 2 };
const q: Pair<number, string> = { first: 1, second: "t" };
const c: Cell = new Cell("c");
const ch: Chain = { a: "x", b: "x" };
console.log(b.value + 1, bs.value, p.first + p.second, q.second, c.v, ch.a + ch.b);
console.log(first(undefined, 4), make([1, 2]).length);
