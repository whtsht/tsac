// error: comparing arrays is not supported
// tsc: accept
const a: number[] | undefined = [1];
const b: number[] = [1];
console.log(a === b);
