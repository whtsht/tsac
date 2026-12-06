// error: Property 'w' does not exist on type 'T'.
// tsc: accept
// setA(b) sets b.k to "a". tsc keeps b.k: "b" after the call, so t.k === b.k would select the member
// of "b"; tsac discards that narrowing, so t keeps both members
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
