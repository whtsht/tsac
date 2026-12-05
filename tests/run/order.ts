// JavaScript evaluates operands and arguments left to right; C leaves the order unspecified.
function show(n: number): number {
  console.log(n);
  return n;
}
function pair(a: number, b: number): number {
  return a * 10 + b;
}
console.log(show(1) + show(2));
console.log(show(3) < show(4));
console.log(pair(show(5), show(6)));
console.log(show(7), show(8));
let x = 1;
console.log(x + (x = 5), x);
let y = 1;
y += y = 10;
console.log(y);
let z = 2;
console.log(z * z++ * z);
let w = 0;
console.log((w = 1) + w, w);
let v = 3;
console.log((v += 1) * v, v);
let q = 1;
q = (q = 5) + q;
console.log(q);
