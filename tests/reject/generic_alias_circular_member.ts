// error: Type alias 'B' circularly references itself.
type B<T> = { k: string } | B<T>;
interface I<T> {
  f: I<B<T>> | null;
}
const i: I<number> | null = null;
console.log(i === null);
