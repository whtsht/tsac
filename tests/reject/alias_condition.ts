// error: types '1' and '2' have no overlap
function f(x: number): void {
  const c = x === 1;
  if (c) {
    if (x === 2) console.log("two");
  }
}
f(1);
