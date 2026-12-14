// error: Parameter cannot have question mark and initializer.
function f(a?: number = 1): number {
  return a;
}
console.log(f());
