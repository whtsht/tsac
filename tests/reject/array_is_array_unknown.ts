// error: narrowing a value of type 'unknown' by Array.isArray is not supported
function f(x: unknown): number {
  return Array.isArray(x) ? 1 : 0;
}
console.log(f(1));
