// error: A rest parameter must be of an array type.
function f(...n: number): number {
  return n;
}
console.log(f(1));
