// a * b + c must round the product before the addition (no fused multiply-add).
// The recurrence keeps the C compiler from evaluating the result at compile time.
function madd(a: number, b: number, c: number): number {
  return a * b + c;
}
let s = 0;
let t = 1;
for (let i = 0; i < 1000; i++) {
  s = madd(s, 1.1, 0.1);
  t = madd(t, 0.999, 1 / 3);
}
console.log(s, t);
