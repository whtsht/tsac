// error: element access on a union of array types is not supported
// tsc: accept
function f(a: number[] | string[]): void {
  console.log(typeof a[0]);
}
f([1]);
