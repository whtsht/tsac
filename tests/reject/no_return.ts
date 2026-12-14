// error: A function whose declared type is neither 'undefined', 'void', nor 'any' must return a value.
function f(): number | undefined {}
console.log(f());
