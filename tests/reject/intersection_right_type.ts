// The right operand of the intersection has a property of a non-literal type
// error: intersection types are supported only in the form
// tsc: accept

type Shape = { kind: "circle"; r: number } | { kind: "rect"; w: number };
function f(s: Shape & { r: number }): number {
  return s.r;
}
console.log("ok");
