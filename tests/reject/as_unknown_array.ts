// error: 'as' to a union of several array types is not supported
// tsc: accept
const u: unknown = [1];
const a = u as number[] | string[];
console.log(typeof a);
