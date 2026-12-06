// error: Type 'number | "b"' is not assignable to type 'number'.
// tsc: accept
// setA(b) sets b.k to "a". tsc keeps b.k: "b" after the call, so x !== b.k would remove "b" from x;
// tsac discards that narrowing, so x keeps its type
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
