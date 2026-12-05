// error: Duplicate identifier 'T'.
// tsc: reject
type T = number;
type T = string;
const x: T = 1;
console.log(x);
