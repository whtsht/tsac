// error: Type alias 'A' circularly references itself.
// tsc: reject
type A = B | undefined;
type B = A;
const x: A = undefined;
console.log(x);
