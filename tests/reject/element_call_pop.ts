// error: Operator '+' cannot be applied to types 'number | undefined' and 'number'.
// tsc: accept
// drop(a) removes a[0]. tsc keeps the narrowing of a[0] after the call; tsac discards it, so a[0]
// has type number | undefined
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
