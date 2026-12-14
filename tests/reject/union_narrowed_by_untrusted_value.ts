// error: Property 'w' does not exist on type 'T'.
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
