// error: passing a value that can be undefined to an optional parameter is not supported
// tsc: accept
let w: number = 1;
if (w > 3) w = 2;
let x: number | undefined = undefined;
if (w > 0) x = 5;
console.log("abc".slice(x));
