// error: concat is only supported with exactly one argument (got 2)
// tsc: accept
const a = [1];
console.log(a.concat([2], [3]).length);
