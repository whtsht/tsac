// error: have no overlap
// tsc: reject
// tsc narrows a.length to 0 and keeps the narrowing after push, which changes the length
function f(a: number[]): void {
  if (a.length === 0) {
    a.push(1);
    if (a.length === 1) console.log("one");
  }
}
f([]);
