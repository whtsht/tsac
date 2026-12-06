// error: a call to a user-defined function or a write to a property with the same name may have replaced the array or removed the element
// tsc: accept
// drop(a) removes a[0], but tsc keeps the narrowing of a[0] after the call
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
