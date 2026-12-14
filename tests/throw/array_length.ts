const a: boolean[] = [];
let n = 0;
while (n < 134217728) n = a.push(true);
console.log(n);
a.push(false);
console.log("not reached");
