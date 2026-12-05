// error: Operator '+' cannot be applied
// tsc: reject
// i does not have a literal type, so a[i] and a[0] are different references for tsc
function f(a: number[], n: number): number {
  const i = n + 0;
  if (a[i] !== undefined) return a[0] + 1;
  return 0;
}
console.log(f([1], 0));
