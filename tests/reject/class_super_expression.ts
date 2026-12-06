// error: a call of 'super' must be a statement at the top level of the constructor
class A {}
class B extends A {
  constructor() {
    const x = super();
    console.log(x);
  }
}
console.log(typeof new B());
