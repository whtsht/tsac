// error: the constructor of a derived class must call 'super' before it returns
class A {}
class B extends A {
  constructor(b: boolean) {
    if (b) return;
    super();
  }
}
console.log(typeof new B(true));
