// error: A spread argument is only supported for the rest parameter of a function declared in the program.
function add(a: number, b: number): number {
  return a + b;
}
const xs: number[] = [1, 2];
console.log(add(...xs));
