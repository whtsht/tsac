// error: A spread argument is only supported for the rest parameter of a function declared in the program.
function join(first: string, ...rest: string[]): string {
  return first + rest.length;
}
const xs: string[] = ["a", "b"];
console.log(join(...xs));
