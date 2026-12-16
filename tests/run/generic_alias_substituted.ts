// An alias instance in a generic signature, substituted at a call, is the instance that the same alias
// with the substituted arguments names elsewhere.
class Box<U> {
  u: U;
  constructor(u: U) {
    this.u = u;
  }
}

type Node<T> = { v: T; box: Box<Node<T>> } | null;

function wrap<T>(x: T, n: Node<T>): Box<Node<T>> {
  return new Box<Node<T>>(n);
}

function first<T>(b: Box<Node<T>>): Node<T> {
  return b.u;
}

const n: Node<number> = { v: 1, box: new Box<Node<number>>(null) };
const b: Box<Node<number>> = wrap(1, n);
const m: Node<number> = first<number>(b);
console.log(b.u === null ? 0 : b.u.v, m === n);
