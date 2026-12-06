// error: console.log arguments must be of a primitive type
function f(a: number[] | undefined): void {
  console.log(a);
}
f(undefined);
