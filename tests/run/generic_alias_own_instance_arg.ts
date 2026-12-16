// A generic alias is applied to its own instance at each level, directly and through another alias.
type A<T> = null | { v: number; p: A<A<T>> };
type M<T> = { v: number; p: N<T> | null } | null;
type N<T> = M<M<T>> | null;

const a: A<string> = { v: 1, p: { v: 2, p: null } };
let n = 0;
if (a !== null) {
  n += a.v;
  if (a.p !== null) n += a.p.v;
}
console.log(n);
const m: M<number> = { v: 3, p: { v: 4, p: null } };
if (m !== null) {
  n += m.v;
  if (m.p !== null) n += m.p.v;
}
console.log(n);
