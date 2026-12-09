// error: Type 'T' is not assignable to type 'number'.
function f<T>(x: T): number {
  const y: number = x;
  return y;
}
console.log("f");
