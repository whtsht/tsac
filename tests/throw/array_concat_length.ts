// concat throws a RangeError when the result would have more than 2^27 elements (V8's limit, measured
// with Deno); a result of exactly 2^27 elements is created.
const a: boolean[] = [];
let n = 0;
while (n < 67108864) n = a.push(true);
const b = a.concat(a);
console.log(b.length);
console.log(b.concat([]).length);
b.concat([false]);
console.log("not reached");
