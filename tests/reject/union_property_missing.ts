// error: Property 'r' does not exist on type
// tsc: reject
type Shape = { kind: "circle"; r: number } | { kind: "square"; side: number };
function f(s: Shape): number {
  return s.r;
}
console.log(f({ kind: "circle", r: 1 }));
