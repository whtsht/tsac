// error: Operator '+' cannot be applied
function f(a: number[]): number {
  const ok = a[0] !== undefined;
  if (ok) return a[0] + 1;
  return 0;
}
console.log(f([1]));
