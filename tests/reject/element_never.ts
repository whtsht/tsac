// error: the element has type 'never' here
// tsc: accept
function f(a: number[]): void {
  if (a[0] === undefined) {
    if (a[0] !== undefined) console.log(a[0]);
  }
}
f([]);
