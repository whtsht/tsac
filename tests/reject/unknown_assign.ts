// error: Type 'unknown' is not assignable to type 'number'.
// tsc: reject
const u: unknown = 1;
const n: number = u;
console.log(n);
