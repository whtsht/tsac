// error: Type 'B' is not assignable to type 'A'. zelk compares class types by name
class A {
  declare x: number;
  constructor() {
    this.x = 1;
  }
}
class B {
  declare x: number;
  constructor() {
    this.x = 2;
  }
}
const a: A = new B();
console.log(a.x);
