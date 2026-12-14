// error: Argument of type 'undefined' is not assignable to parameter of type 'number'.
function twice(n: number): number {
  return n * 2;
}
function f(y: number | undefined): number {
  return y ?? twice(y);
}
console.log(f(1));
