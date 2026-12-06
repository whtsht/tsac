// error: Duplicate identifier 'A'.
interface A {
  x: number;
}
class A {}
console.log(typeof new A());
