// error: destructuring in for-of is only supported for the entries of a Map
// tsc: accept
const a: number[][] = [[1, 2]];
for (const [x, y] of a) console.log(x, y);
