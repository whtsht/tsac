// error: Conversion of type 'string' to type 'number' may be a mistake
// tsc: reject
const s = "abc";
console.log(s as number);
