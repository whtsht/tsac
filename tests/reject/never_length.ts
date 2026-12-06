// error: Type 'number' is not assignable to type 'string'.
// tsc: accept
// tsc keeps the narrowing of a.length to 0 after push, so it gives a.length the type never in the
// branch, which runs; tsac discards that narrowing at the push
const a: number[] = [];
if (a.length === 0) {
  a.push(1);
  if (a.length !== 0) {
    const s: string = a.length;
    console.log(s);
  }
}
