// error: Operator '*' cannot be applied to types 'number | string | undefined' and 'number'.
// tsc: accept
// bump(b) sets b.n to 1, so i is 1 and the typeof check narrows a[1]. tsc keeps b.n: 0 after the call
// and would narrow a[0]; tsac discards that narrowing, so i has type number and the check narrows a[i]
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
