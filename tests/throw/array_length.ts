// push throws a RangeError when the array already has 2^27 elements (V8's limit, measured with Deno).
const a: boolean[] = [];
let n = 0;
while (n < 134217728) n = a.push(true);
console.log(n);
a.push(false);
console.log("not reached");
