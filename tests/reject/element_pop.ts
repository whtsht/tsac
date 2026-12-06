// error: a call to pop may have removed the element
// tsc: accept
// tsc keeps the narrowing of a[0] to number after the pop, while the element no longer exists
function f(a: number[]): number {
  if (a[0] !== undefined) {
    a.pop();
    return a[0] + 1;
  }
  return 0;
}
console.log(f([1]));
