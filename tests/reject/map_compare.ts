// error: comparing Maps is not supported
// tsc: accept
const a = new Map<string, number>();
const b = a;
console.log(a === b);
