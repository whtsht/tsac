// error: Type 'number' is not assignable to type 'string'.
const a: number[] = [];
if (a.length === 0) {
  a.push(1);
  if (a.length !== 0) {
    const s: string = a.length;
    console.log(s);
  }
}
