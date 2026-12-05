// error: reading a variable narrowed to '{ k: "b"; w: string; }' is not supported here
// tsc: accept
// tsc keeps `b.k: "b"` after setA, so t.k === b.k would select the member of "b" while b.k is "a"
type T = { k: "a"; v: number } | { k: "b"; w: string };
interface Box {
  k: "a" | "b";
}
function setA(b: Box): void {
  b.k = "a";
}
function f(b: Box, t: T): string {
  if (b.k === "b") {
    setA(b);
    if (t.k === b.k) return t.w;
  }
  return "";
}
console.log(f({ k: "b" }, { k: "a", v: 1 }));
