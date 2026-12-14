// error: Duplicate identifier 'kind'.

type Shape = { kind: "circle"; r: number } | { kind: "rect"; w: number };
function f(s: Shape & { kind: "rect"; kind: "rect" }): number {
  return s.w;
}
console.log("ok");
