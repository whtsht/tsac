// error: '??' on a value of type 'unknown' is not supported
// tsc: accept
const u: unknown = 1;
const v = u ?? 2;
console.log(typeof v);
