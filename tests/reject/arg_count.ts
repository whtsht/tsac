// error: Expected 1 arguments, but got 2.
// tsc: reject
function f(n: number): number {
  return n;
}
console.log(f(1, 2));
