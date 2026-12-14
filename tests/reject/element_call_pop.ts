// error: Operator '+' cannot be applied to types 'number | undefined' and 'number'.
function drop(b: number[]): void {
  b.pop();
}
function f(a: number[]): number {
  if (a[0] !== undefined) {
    drop(a);
    return a[0] + 1;
  }
  return 0;
}
console.log(f([1]));
