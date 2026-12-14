// error: Operator '+' cannot be applied
function f(a: number[]): number {
  if (a[-0] !== undefined) return a[-0] + 1;
  return 0;
}
console.log(f([1]));
