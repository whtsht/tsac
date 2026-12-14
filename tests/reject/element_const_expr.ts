// error: Operator '+' cannot be applied
function f(a: number[], n: number): number {
  const i = n + 0;
  if (a[i] !== undefined) return a[0] + 1;
  return 0;
}
console.log(f([1], 0));
