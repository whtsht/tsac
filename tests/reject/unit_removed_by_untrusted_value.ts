// error: reading a variable narrowed to 'number' is not supported here
// tsc: accept
// tsc keeps `b.k: "b"` after setA, so x !== b.k would remove "b" from x while b.k is "a"
interface Box {
  k: "a" | "b";
}
function setA(b: Box): void {
  b.k = "a";
}
function f(b: Box, x: "b" | number): number {
  if (b.k === "b") {
    setA(b);
    if (x !== b.k) return x;
  }
  return 0;
}
console.log(f({ k: "b" }, "b"));
