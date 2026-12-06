// error: Property 'r' does not exist on type 'Shape'.
// tsc: accept
// The call may replace h.s with a square. tsc keeps the narrowing of h.s after the call; tsac discards
// it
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
