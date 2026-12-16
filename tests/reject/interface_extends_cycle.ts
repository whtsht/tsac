// error: recursively references itself as a base type
interface A extends B {
  a: number;
}
interface B extends A {
  b: number;
}
const a: A = { a: 1, b: 2 };
console.log(a.a);
