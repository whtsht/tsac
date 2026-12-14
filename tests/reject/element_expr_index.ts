// error: Operator '+' cannot be applied
function f(a: number[], i: number): number {
  if (a[i + 1] !== undefined) return a[i + 1] + 1;
  return 0;
}
console.log(f([1], 0));
