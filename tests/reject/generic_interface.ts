// error: generics are not supported yet
interface Box<T> {
  value: T;
}
const b: Box<number> = { value: 1 };
console.log(b.value);
