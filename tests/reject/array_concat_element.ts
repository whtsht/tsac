// error: concat is only supported with an argument of an array type
// tsc: accept
const a = [1];
console.log(a.concat(2).length);
