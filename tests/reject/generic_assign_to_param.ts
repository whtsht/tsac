// error: Type 'number' is not assignable to type 'T'.
function f<T>(x: T): T {
  const n: number = 1;
  const y: T = n;
  return y;
}
console.log("f");
