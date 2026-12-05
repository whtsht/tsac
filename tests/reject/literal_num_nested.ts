// error: types '1' and '2' have no overlap
// tsc: reject
function f(n: number): void {
  if (n === 1) {
    if (n === 2) {
      console.log(n);
    }
  }
}
f(1);
