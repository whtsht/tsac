// error: Implicit conversion of a 'symbol' to a 'string' will fail at runtime.
const s = Symbol("s");
console.log("" + s);
