// error: reading a property narrowed to '0' is not supported here
// tsc: accept
// i would have tsc's type 0 but the value 1, so tsc would record the typeof check of a[1] for a[0]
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
