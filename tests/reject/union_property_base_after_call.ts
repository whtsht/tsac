// error: reading a property narrowed to '{ kind: "circle"; r: number; }' is not supported here
// tsc: accept
// tsc keeps the narrowing of h.s after the call, which may have replaced h.s with a square
type Shape = { kind: "circle"; r: number } | { kind: "square"; side: number };
interface Holder {
  s: Shape;
}
function g(h: Holder): void {
  h.s = { kind: "square", side: 2 };
}
function f(h: Holder): number {
  if (h.s.kind === "circle") {
    g(h);
    return h.s.r;
  }
  return 0;
}
console.log(f({ s: { kind: "circle", r: 1 } }));
