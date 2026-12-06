// error: Function lacks ending return statement
function f(n: number): number {
  if (n > 0) {
    return 1;
  }
}
console.log(f(1));
