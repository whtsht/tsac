// error: Operator '+' cannot be applied to types 'number | undefined' and 'number'.
// tsc: accept
// The pop removes a[0]. tsc keeps the narrowing of a[0] to number after the pop; tsac discards it
function f(a: number[]): number {
  if (a[0] !== undefined) {
    a.pop();
    return a[0] + 1;
  }
  return 0;
}
console.log(f([1]));
