// error: includes is only supported with exactly one argument (got 2)
// tsc: accept
const a = [1, 2];
console.log(a.includes(2, 1));
