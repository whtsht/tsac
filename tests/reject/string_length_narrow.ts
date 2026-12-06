// error: have no overlap
function f(s: string): void {
  if (s.length === 0) {
    if (s.length === 1) console.log("one");
  }
}
f("");
