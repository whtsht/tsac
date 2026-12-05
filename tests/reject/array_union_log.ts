// error: console.log arguments must be of a primitive type
// tsc: accept
function f(a: number[] | undefined): void {
  console.log(a);
}
f(undefined);
