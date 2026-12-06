// error: Constructors for derived classes must contain a 'super' call.
class A {}
class B extends A {
  declare x: number;
  constructor() {
    this.x = 1;
  }
}
console.log(new B().x);
