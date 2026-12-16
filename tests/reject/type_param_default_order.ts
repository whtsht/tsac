// error: Required type parameters may not follow optional type parameters.
interface Box<T = number, U> {
  t: T;
  u: U;
}
const b: Box<number, number> = { t: 1, u: 2 };
console.log(b.t);
