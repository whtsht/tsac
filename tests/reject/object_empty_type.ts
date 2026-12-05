// error: object types without properties are not supported
// tsc: accept
// tsc's {} accepts every value except null and undefined
type Empty = {};
const e: Empty = 1;
console.log(typeof e);
