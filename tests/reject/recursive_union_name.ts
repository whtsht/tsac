// error: Type 'T | undefined' is not assignable to type 'number'.
type T = { k: "a"; next: T[] } | { k: "b" };
function f(t: T | undefined): number {
  return t;
}
console.log(f(undefined));
