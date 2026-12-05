// V8 keeps a stack frame for a call in tail position, so this recursion also exhausts the stack
// (the C compiler must not turn the call into a jump).
function f(n: number): number {
  return f(n + 1);
}
console.log("start");
console.log(f(0));
