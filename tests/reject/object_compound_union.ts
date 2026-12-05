// error: compound assignment to a property of a union type is not supported
// tsc: reject
const o: { n: number | undefined } = { n: 1 };
o.n += 1;
console.log(o.n);
