// error: Expected 0 type arguments, but got 1.
function f(x: number): number {
  return x;
}
console.log(f<number>(1));
