// The selected property has a non-literal type in a member, so tsc does not reduce that member to never
// error: a member of the left operand has no property 'kind' of a literal type
// tsc: accept

type Shape = { kind: string; r: number } | { kind: "rect"; w: number };
function f(s: Shape & { kind: "rect" }): number {
  return 1;
}
console.log("ok");
