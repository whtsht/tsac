// error: Expected 1-2 type arguments, but got 3.
function f<T, U = string>(x: T, y: U): T {
  return x;
}
console.log(f<number, string, boolean>(1, "a"));
