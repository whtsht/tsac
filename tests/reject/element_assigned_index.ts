// error: Operator '+' cannot be applied
// tsc: reject
// tsc does not narrow a[i] when i is assigned after its declaration
function f(a: number[], n: number): number {
  let i = n;
  i = n;
  if (a[i] !== undefined) return a[i] + 1;
  return 0;
}
console.log(f([1], 0));
