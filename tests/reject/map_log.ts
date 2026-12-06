// error: console.log arguments must be of a primitive type (got 'Map<string, number>')
// tsc: accept
const m = new Map<string, number>();
console.log(m);
