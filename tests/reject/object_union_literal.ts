// error: an object literal whose expected type is a union of object types is not supported yet
// tsc: accept
type A = { a: number };
type B = { b: string };
const u: A | B = { a: 1 };
console.log(typeof u);
