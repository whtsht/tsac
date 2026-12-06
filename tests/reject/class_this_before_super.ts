// error: 'super' must be called before accessing 'this' in the constructor of a derived class.
class A {}
class B extends A {
  declare x: number;
  constructor() {
    this.x = 1;
    super();
  }
}
console.log(new B().x);
