// error: its type differs among the members
// tsc: accept
type A = { k: "a"; v: "x" | "y" };
type B = { k: "b"; v: "x" };
function f(u: A | B): void {
  u.v = "x";
}
f({ k: "a", v: "y" });
