// error: Operator '+' cannot be applied to types 'number | undefined' and 'number'.
// tsc: reject
// noUncheckedIndexedAccess: an element read has type number | undefined
const a = [1];
console.log(a[0] + 1);
