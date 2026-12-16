// error: Interface 'C' cannot simultaneously extend types 'A' and 'B'.
interface A {
  x: number;
}
interface B {
  x: string;
}
interface C extends A, B {}
const c: C = { x: 1 };
console.log(c.x);
