// error: Operator '+' cannot be applied to types 'number | undefined' and 'number'.
function f(x: number | undefined): number {
  return x + 1;
}
console.log(f(1));
