// error: ++ is only supported on variables declared as 'number'
// tsc: accept
let x: number | undefined = 1;
x++;
console.log(x);
