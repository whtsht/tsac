// error: does not satisfy the constraint
interface Box<T extends number = string> {
  t: T;
}
const b: Box = { t: 1 };
console.log(b.t);
