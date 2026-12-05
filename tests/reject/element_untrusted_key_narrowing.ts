// error: reading an element narrowed to 'number' is not supported here
// tsc: accept
// i has tsc's type 0 but the value 1, so tsc records the typeof check of a[1] for a[0]
interface Box {
  n: number;
}
function bump(b: Box): void {
  b.n = 1;
}
const b: Box = { n: 0 };
const a: (number | string)[] = ["x", 2];
if (b.n === 0) {
  bump(b);
  const i = b.n;
  if (typeof a[i] === "number") {
    console.log(a[0] * 2);
  }
}
