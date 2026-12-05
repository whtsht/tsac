// error: must select one of them by literal values of discriminant properties
// tsc: accept
type A = { a: number };
type B = { b: string };
const u: A | B = { a: 1 };
console.log(typeof u);
