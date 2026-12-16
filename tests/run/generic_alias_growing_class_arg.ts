// The argument of a generic class grows at each level of a generic alias; its name stays short, since an
// alias instance is named by the alias and its arguments.
class D<X> {
  x: X;
  constructor(x: X) {
    this.x = x;
  }
}

type A<T> = { d: D<T>; q: A<A<T>> } | T | null;

const a: A<number> = null;
const b: A<number> = 2;
console.log(a === null, b);
