// error: Type instantiation is excessively deep and possibly infinite.
interface L<T> {
  v: T;
  next: L<{ a: T; b: T }> | null;
}
const l: L<number> | null = null;
console.log(l === null);
