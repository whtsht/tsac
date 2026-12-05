// error: A function whose declared type is neither 'undefined', 'void', nor 'any' must return a value.
// tsc: reject
// A function without any return statement must not reach its end (TS2355)
function f(): number | undefined {}
console.log(f());
