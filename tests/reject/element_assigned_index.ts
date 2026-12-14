// error: Operator '+' cannot be applied
function f(a: number[], n: number): number {
  let i = n;
  i = n;
  if (a[i] !== undefined) return a[i] + 1;
  return 0;
}
console.log(f([1], 0));
