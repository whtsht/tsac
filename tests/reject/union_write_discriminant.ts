// error: its type differs among the members
type Shape = { kind: "circle"; r: number } | { kind: "square"; side: number };
function f(s: Shape): void {
  s.kind = "square";
}
f({ kind: "circle", r: 1 });
