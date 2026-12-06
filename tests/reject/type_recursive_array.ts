// error: a type alias that refers to itself through an array or Map type is not supported yet
// tsc: accept
type A = B | undefined;
type B = A[];
const x: A = undefined;
console.log(x);
