// error: 'length' has type 'never' here
// tsc: accept
// tsc keeps the narrowing of a.length after push, so the branch runs although its type is never
const a: number[] = [];
if (a.length === 0) {
  a.push(1);
  if (a.length !== 0) {
    const s: string = a.length;
    console.log(s);
  }
}
