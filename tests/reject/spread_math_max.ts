// error: A spread argument is only supported for the rest parameter of a function declared in the program.
const xs: number[] = [1, 2];
console.log(Math.max(...xs));
