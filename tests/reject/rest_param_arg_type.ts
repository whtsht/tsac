// error: Type '"a"' is not assignable to type 'number'.
function sum(...xs: number[]): number {
  return xs.length;
}
console.log(sum(1, "a"));
