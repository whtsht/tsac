// error: reading an element narrowed to 'undefined' is not supported
// tsc: accept
// tsc keeps the narrowing to undefined after the push, while the element then exists
function f(a: number[]): void {
  if (a[0] === undefined) {
    a.push(1);
    console.log(a[0]);
  }
}
f([]);
