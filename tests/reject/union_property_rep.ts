// error: its types in the members have different C representations
type A = { k: "a"; x: number };
type B = { k: "b"; x: string };
function f(u: A | B): number | string {
  return u.x;
}
console.log(f({ k: "a", x: 1 }));
