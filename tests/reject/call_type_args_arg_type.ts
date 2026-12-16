// error: Argument of type '"a"' is not assignable to parameter of type 'number'.
function f<T>(x: T): T {
  return x;
}
console.log(f<number>("a"));
