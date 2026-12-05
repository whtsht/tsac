// error: Argument of type 'undefined' is not assignable to parameter of type 'number'.
// tsc: reject
// The left operand is undefined while the right operand is evaluated
function twice(n: number): number {
  return n * 2;
}
function f(y: number | undefined): number {
  return y ?? twice(y);
}
console.log(f(1));
