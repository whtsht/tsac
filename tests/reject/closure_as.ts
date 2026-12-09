// error: 'as' to a function type is only supported from a type that has that function type (the run-time check of 'as' cannot test the parameter types and the return type of a function)
const u: unknown = 1;
const f = u as () => number;
console.log(f());
