// error: This expression is always nullish.
// tsc: reject
const y = undefined ?? 3;
console.log(y);
