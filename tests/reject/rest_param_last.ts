// error: A rest parameter must be last in a parameter list.
function f(...xs: number[], y: number): number {
  return y;
}
console.log(f(1));
