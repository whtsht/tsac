// error: Type instantiation is excessively deep and possibly infinite.
interface L<T> {
  v: T;
  next: L<{ w: T }> | null;
}
const l: L<number> = { v: 1, next: null };
console.log(l.v);
