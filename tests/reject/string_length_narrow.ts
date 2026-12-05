// error: have no overlap
// tsc: reject
function f(s: string): void {
  if (s.length === 0) {
    if (s.length === 1) console.log("one");
  }
}
f("");
