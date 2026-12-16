// error: Generic type 'Box<T, U>' requires 1 and 2 type argument(s).
interface Box<T, U = T> {
  t: T;
  u: U;
}
const b: Box = { t: 1, u: 2 };
console.log(b.t);
