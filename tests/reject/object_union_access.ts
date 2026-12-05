// error: property access on a union of object types is not supported yet
// tsc: accept
type A = { k: number; a: number };
type B = { k: number; b: string };
function f(u: A | B): number {
  return u.k;
}
console.log(f({ k: 1, a: 2 }));
