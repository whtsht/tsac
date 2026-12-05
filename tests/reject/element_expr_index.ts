// error: Operator '+' cannot be applied
// tsc: reject
// tsc narrows a[x] only when x is a literal or a variable, not for other expressions
function f(a: number[], i: number): number {
  if (a[i + 1] !== undefined) return a[i + 1] + 1;
  return 0;
}
console.log(f([1], 0));
