// error: Expected 0 arguments, but got 1.
class A {}
class B extends A {
  constructor() {
    super(1);
  }
}
console.log(typeof new B());
