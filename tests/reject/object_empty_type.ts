// error: object types without properties are not supported
type Empty = {};
const e: Empty = 1;
console.log(typeof e);
