// error: Operator '*' cannot be applied to types 'number | string | undefined' and 'number'.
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
