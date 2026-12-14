const a: boolean[] = [];
let n = 0;
while (n < 67108864) n = a.push(true);
const b = a.concat(a);
console.log(b.length);
console.log(b.concat([]).length);
b.concat([false]);
console.log("not reached");
