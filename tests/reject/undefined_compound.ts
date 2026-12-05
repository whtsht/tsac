// error: compound assignment to a variable of a union type is not supported
// tsc: accept
let x: number | undefined = 1;
x += 1;
console.log(x);
