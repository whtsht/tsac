// error: Type 'T | undefined' is not assignable to type 'number'.
// tsc: reject
// A union type alias whose members refer to the alias is printed by its name, as tsc does
type T = { k: "a"; next: T[] } | { k: "b" };
function f(t: T | undefined): number {
  return t;
}
console.log(f(undefined));
