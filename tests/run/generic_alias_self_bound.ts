// A type parameter's constraint or default refers to the type that declares it.
type R<T extends R<string>> = T | null;
type P<T, U = P<T, string>> = [T, U] | null;
type Q<T, U = Q<T, string>> = { t: T; u: U };

interface Cmp<T extends Cmp<T>> {
  lt(o: T): boolean;
}
class N implements Cmp<N> {
  v: number;
  constructor(v: number) {
    this.v = v;
  }
  lt(o: N): boolean {
    return this.v < o.v;
  }
}
function min<T extends Cmp<T>>(a: T, b: T): T {
  return a.lt(b) ? a : b;
}

const r: R<null> = null;
const p: P<number> = [1, [2, "s"]];
const q: Q<number> = { t: 3, u: { t: 4, u: "t" } };
console.log(r, p === null ? 0 : p[0], q.t, q.u.u);
console.log(min(new N(6), new N(5)).v);
