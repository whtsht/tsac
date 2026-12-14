// error: a member of the left operand has no property 'kind' of a literal type

type Shape = { kind: string; r: number } | { kind: "rect"; w: number };
function f(s: Shape & { kind: "rect" }): number {
  return 1;
}
console.log("ok");
