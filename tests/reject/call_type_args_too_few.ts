// error: Expected 2 type arguments, but got 1.
function f<T, U>(x: T, y: U): T {
  return x;
}
console.log(f<number>(1, "a"));
