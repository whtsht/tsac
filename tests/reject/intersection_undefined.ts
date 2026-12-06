// The left operand of the intersection has a member that is not an object type
// error: the left operand has the member 'undefined'
// tsc: accept

type Shape = { kind: "circle"; r: number } | { kind: "rect"; w: number };
function f(s: (Shape | undefined) & { kind: "rect" }): number {
  return s.w;
}
console.log("ok");
