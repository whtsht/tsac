// error: Operator '+' cannot be applied to types 'T' and 'number'.
function f<T>(x: T): number {
  return x + 1;
}
console.log("f");
