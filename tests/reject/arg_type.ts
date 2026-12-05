// error: Argument of type 'true' is not assignable to parameter of type 'number'.
// tsc: reject
function f(n: number): number {
  return n;
}
console.log(f(true));
