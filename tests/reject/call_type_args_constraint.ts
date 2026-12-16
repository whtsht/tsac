// error: Type 'string' does not satisfy the constraint 'number'.
function f<T extends number>(x: T): T {
  return x;
}
console.log(f<string>("a"));
