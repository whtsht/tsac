// An intersection that selects no member; tsc gives it the type never
// error: the intersection selects no member of the left operand
// tsc: accept

type Shape = { kind: "circle"; r: number } | { kind: "rect"; w: number };
function f(s: Shape & { kind: "triangle" }): number {
  return 1;
}
console.log("ok");
