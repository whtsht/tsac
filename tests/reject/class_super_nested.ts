// error: a call of 'super' must be a statement at the top level of the constructor
class A {}
class B extends A {
  constructor(b: boolean) {
    if (b) super();
    else super();
  }
}
console.log(typeof new B(true));
