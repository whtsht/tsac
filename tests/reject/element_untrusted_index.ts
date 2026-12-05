// error: reading 'length' narrowed to '1' is not supported here
// tsc: accept
// tsc keeps `a.length: 1` after the push, so `i` would have type 1 while its value is 2, and tsc
// would name a[i] as a[1]
const a: number[] = [5];
if (a.length === 1) {
  a.push(6);
  const i = a.length;
  if (a[1] !== undefined) {
    console.log(a[i]);
  }
}
