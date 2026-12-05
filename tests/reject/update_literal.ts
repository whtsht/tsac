// error: ++ is only supported on variables declared as 'number'
// tsc: accept
// tsc accepts ++ on a literal type: x would have the type 0 | 1 while its value is 2
let x: 0 | 1 = 1;
x++;
console.log(x);
