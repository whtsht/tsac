// A type argument grows inside an anonymous object type at each level of the alias.
type L<T> = { v: T; next: L<{ w: T }> } | null;

const l: L<number> = { v: 1, next: { v: { w: 2 }, next: { v: { w: { w: 3 } }, next: null } } };
let n = 0;
if (l !== null) {
  n += l.v;
  const m = l.next;
  if (m !== null) {
    n += m.v.w;
    const o = m.next;
    if (o !== null) n += o.v.w.w;
  }
}
console.log(n);
