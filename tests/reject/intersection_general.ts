// A general intersection of object types
// error: intersection types are supported only in the form
// tsc: accept

interface A {
  a: number;
}
interface B {
  b: number;
}
type X = A & B;
const x: X = { a: 1, b: 2 };
console.log(x.a, x.b);
