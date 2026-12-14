// error: the left operand has the member 'undefined'

type Shape = { kind: "circle"; r: number } | { kind: "rect"; w: number };
function f(s: (Shape | undefined) & { kind: "rect" }): number {
  return s.w;
}
console.log("ok");
