// error: optional parameters of function types are not supported yet
function call(f: (x?: number) => number): number {
  return f(1);
}
console.log(call((x) => 1));
