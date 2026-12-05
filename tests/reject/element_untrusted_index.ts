// error: tsc names the element by the literal type of the index
// tsc: accept
// tsc keeps `a.length: 1` after the push, so `i` has type 1 while its value is 2; a[i] is not a[1]
const a: number[] = [5];
if (a.length === 1) {
  a.push(6);
  const i = a.length;
  if (a[1] !== undefined) {
    console.log(a[i]);
  }
}
