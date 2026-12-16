// error: Interface 'B' incorrectly extends interface 'A'. Types of property 'x' are incompatible.
interface A {
  x: number;
}
interface B extends A {
  x: string;
}
const b: B = { x: "s" };
console.log(b.x);
