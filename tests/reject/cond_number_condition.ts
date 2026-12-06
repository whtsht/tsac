// error: a condition must be of type 'boolean'
// tsc: accept
let w: number = 1;
if (w > 3) w = 2;
let x: number | undefined = undefined;
if (w > 0) x = 5;
console.log(w ? 1 : 2);
