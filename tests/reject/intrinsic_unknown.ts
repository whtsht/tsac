// error: 'twice' is not an intrinsic function
// tsc: accept
// @tsac-intrinsic
function twice(n: number): number {
  return n * 2;
}
console.log(twice(1));
