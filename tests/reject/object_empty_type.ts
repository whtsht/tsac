// error: object types without properties are not supported
// tsc's {} accepts every value except null and undefined
type Empty = {};
const e: Empty = 1;
console.log(typeof e);
