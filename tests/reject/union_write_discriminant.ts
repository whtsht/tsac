// error: its type differs among the members
// tsc: accept
// tsc accepts the write; the object would keep the properties of a circle with the discriminant of a
// square
type Shape = { kind: "circle"; r: number } | { kind: "square"; side: number };
function f(s: Shape): void {
  s.kind = "square";
}
f({ kind: "circle", r: 1 });
