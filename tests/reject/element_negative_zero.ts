// error: Operator '+' cannot be applied
// tsc: reject
// -0 is a unary expression, not a literal, so tsc does not narrow a[-0]
function f(a: number[]): number {
  if (a[-0] !== undefined) return a[-0] + 1;
  return 0;
}
console.log(f([1]));
