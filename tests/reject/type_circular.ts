// error: Type alias 'A' circularly references itself.
type A = B | undefined;
type B = A;
const x: A = undefined;
console.log(x);
