// error: narrowing a value of type 'unknown' by typeof 'object' is not supported
function f(x: unknown): number {
  if (typeof x === "object") return x.length;
  return 0;
}
console.log(f([1]));
