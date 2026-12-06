// The global Infinity is the IEEE 754 positive infinity, and arithmetic on it follows IEEE 754.
const inf = Infinity;
const negInf = -Infinity;
console.log(inf, negInf, Infinity + 1, Infinity - Infinity, Infinity * 0, 1 / Infinity, -1 / Infinity);
console.log(inf === 1 / 0, negInf === -1 / 0, Infinity > 1e308, -Infinity < -1e308);
console.log("x" + Infinity);
console.log(Math.floor(Infinity), Math.sqrt(Infinity));
let smallest = Infinity;
const xs: number[] = [3, -2, 7];
for (const x of xs) {
  if (x < smallest) smallest = x;
}
console.log(smallest);
const m: number | undefined = Infinity;
console.log(m);
console.log("abcdef".slice(2, Infinity));
console.log([1, 2, 3].slice(1, Infinity).length);
