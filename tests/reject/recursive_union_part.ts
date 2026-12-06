// error: Type '{ k: "a"; next: ... | undefined; }' is not assignable to type 'number'.
// tsc: reject
// next refers to only part of the members of T, so T is not printed by name there. The object type
// being printed is printed as "..." where it appears again. tsc prints (... & { k: "a"; }), and tsac
// does not keep intersections in types.
type T = { k: "a"; next: (T & { k: "a" }) | undefined } | { k: "b" };
function f(t: T): number {
  if (t.k === "a") return t;
  return 0;
}
console.log(f({ k: "b" }));
