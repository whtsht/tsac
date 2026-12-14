// error: Type '{ k: "a"; next: ... | undefined; }' is not assignable to type 'number'.
type T = { k: "a"; next: (T & { k: "a" }) | undefined } | { k: "b" };
function f(t: T): number {
  if (t.k === "a") return t;
  return 0;
}
console.log(f({ k: "b" }));
