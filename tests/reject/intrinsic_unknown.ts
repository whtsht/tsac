// error: 'twice' is not an intrinsic function
// @tsac-intrinsic
function twice(n: number): number {
  return n * 2;
}
console.log(twice(1));
