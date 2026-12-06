// error: Expected 1-2 arguments, but got 0.
function f(a: number, b?: number): number {
  return b ?? a;
}
console.log(f());
