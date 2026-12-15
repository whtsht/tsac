// error: a rest element in an object destructuring pattern is not supported
const { a, ...others } = { a: 1, b: 2 };
console.log(a, others);
