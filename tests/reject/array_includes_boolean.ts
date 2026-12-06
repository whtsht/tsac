// error: includes is only supported on arrays of numbers or strings
// tsc: accept
const a = [true];
console.log(a.includes(true));
