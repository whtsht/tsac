// error: destructuring parameters are only supported in a function implementation
type F = ({ a }: { a: number }) => number;
const f: F = (o: { a: number }) => o.a;
console.log(f({ a: 1 }));
