// error: The left-hand side of an 'instanceof' expression must be of type 'any', an object type or a type parameter.
class A {}
const n: number = 1;
console.log(n instanceof A);
