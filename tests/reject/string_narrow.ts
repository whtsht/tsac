// error: types '"a"' and '"b"' have no overlap
function f(s: string): void {
  if (s === "a") {
    console.log(s === "b");
  }
}
f("a");
