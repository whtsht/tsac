// error: 'as' from type 'unknown' to type '0' is not supported
const u: unknown = 1;
const i = u as 0;
console.log(i);
