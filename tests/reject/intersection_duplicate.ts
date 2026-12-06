// The right operand of the intersection declares a property twice
// error: Duplicate identifier 'kind'.
// tsc: reject

type Shape = { kind: "circle"; r: number } | { kind: "rect"; w: number };
function f(s: Shape & { kind: "rect"; kind: "rect" }): number {
  return s.w;
}
console.log("ok");
