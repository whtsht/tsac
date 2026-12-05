// error: console.log arguments must be of a primitive type (got 'unknown')
// tsc: accept
const u: unknown = 1;
console.log("value", u);
