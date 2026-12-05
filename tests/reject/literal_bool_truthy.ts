// error: types 'true' and 'false' have no overlap
// tsc: reject
function f(b: boolean): void {
  if (b) {
    if (b === false) {
      console.log(b);
    }
  }
}
f(true);
