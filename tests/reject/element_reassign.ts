// error: Operator '+' cannot be applied
// An assignment to a discards the narrowing of its elements
function f(a: number[]): number {
  if (a[0] !== undefined) {
    a = [2];
    return a[0] + 1;
  }
  return 0;
}
console.log(f([1]));
