// error: 'as' from type 'unknown' to type '0' is not supported
// tsc: accept
// The run-time check of `as` tests only that the value is a number, so i would have the type 0 while
// its value is 1
const u: unknown = 1;
const i = u as 0;
console.log(i);
