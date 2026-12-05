// error: types '"a"' and '"b"' have no overlap
// tsc: reject
function f(s: string): void {
  if (s === "a") {
    console.log(s === "b");
  }
}
f("a");
