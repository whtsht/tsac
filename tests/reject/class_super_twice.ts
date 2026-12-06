// error: 'super' is called more than once in the constructor
class A {}
class B extends A {
  constructor() {
    super();
    super();
  }
}
console.log(typeof new B());
