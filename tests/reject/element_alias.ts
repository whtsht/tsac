// error: Operator '+' cannot be applied
// tsc: reject
// tsc does not apply aliased conditions to element references (isConstantReference)
function f(a: number[]): number {
  const ok = a[0] !== undefined;
  if (ok) return a[0] + 1;
  return 0;
}
console.log(f([1]));
