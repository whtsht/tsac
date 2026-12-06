// error: Type '{ k: "a"; next: T[]; }' is not assignable to type 'number'.
// tsc: reject
// A member of a recursive union alias is printed with its properties; the alias in them by its name
type T = { k: "a"; next: T[] } | { k: "b" };
function f(t: T): number {
  if (t.k === "a") return t;
  return 0;
}
console.log(f({ k: "b" }));
