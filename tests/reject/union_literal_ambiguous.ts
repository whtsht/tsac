// error: must select one of them by literal values of discriminant properties
// tsc: accept
type T = { k: "a"; v: number } | { k: "b"; v: number };
function f(c: "a" | "b"): T {
  return { k: c, v: 1 };
}
console.log(f("a").v);
