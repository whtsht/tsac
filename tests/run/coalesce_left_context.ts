// The type of the left operand of `??` gives the right operand its literal and tuple types.
type K = { kind: "a" | "b"; n: number };
function takesKind(k: K): string {
  return k.kind + k.n;
}
function f(o: K | undefined): string {
  const v = o ?? { kind: "a", n: 1 };
  return takesKind(v);
}
function g(x: "a" | "b" | undefined): "a" | "b" {
  const v = x ?? "a";
  return v;
}
function h(n: 0 | 1 | undefined): 0 | 1 {
  const v = n ?? 0;
  return v;
}
function t(p: [number, string] | undefined): string {
  const v = p ?? [1, "s"];
  return v[1];
}
console.log("r", f(undefined), g(undefined), h(undefined), t(undefined), t([2, "q"]));
