// Math.abs, Math.round, Math.max and Math.min with halves, signed zeros, NaN and infinities
const xs: number[] = [0, -0, 0.5, -0.5, 1.5, -1.5, 2.5, -2.5, 0.49999999999999994, -0.49999999999999994];
for (const x of xs) {
  console.log(Math.abs(x), Math.round(x), 1 / Math.round(x));
}
const ys: number[] = [
  4503599627370495.5,
  -4503599627370495.5,
  1e300,
  -1e300,
  0 / 0,
  1 / 0,
  -1 / 0,
  7.3,
  -7.7,
];
for (const y of ys) {
  console.log(Math.abs(y), Math.round(y));
}
console.log(Math.max(1, 2), Math.max(2, 1), Math.min(1, 2), Math.min(2, 1));
console.log(Math.max(), Math.min(), Math.max(5), Math.min(5));
console.log(1 / Math.max(-0, 0), 1 / Math.max(0, -0), 1 / Math.min(-0, 0), 1 / Math.min(0, -0));
console.log(Math.max(1, 0 / 0, 3), Math.min(0 / 0, 1), Math.max(-1 / 0, -5), Math.min(1 / 0, 5));
console.log(Math.max(3, 9, 4, 1), Math.min(3, 9, 4, 1, -2));
const counter = { n: 0 };
function next(): number {
  counter.n += 1;
  return counter.n;
}
console.log(Math.max(next(), next(), next()), counter.n);
