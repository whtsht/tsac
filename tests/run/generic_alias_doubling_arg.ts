// The argument of a generic class doubles in size at each level of a generic alias. The names of the
// instances print a long type argument in part, as tsc truncates a long type.
class D<X> {
  x: X;
  constructor(x: X) {
    this.x = x;
  }
}

type L<T> = { v: D<T>; next: L<{ a: T; b: T }> } | null;

const l: L<number> = { v: new D<number>(1), next: null };
console.log(l === null ? 0 : l.v.x);
