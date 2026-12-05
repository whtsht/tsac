// Unbounded recursion exhausts the stack: RangeError: Maximum call stack size exceeded.
// The output before the exception is printed.
function f(n: number): number {
  return f(n + 1) + 1;
}
console.log("start");
console.log(f(0));
