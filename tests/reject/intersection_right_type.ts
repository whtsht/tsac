// error: intersection types are supported only in the form

type Shape = { kind: "circle"; r: number } | { kind: "rect"; w: number };
function f(s: Shape & { r: number }): number {
  return s.r;
}
console.log("ok");
