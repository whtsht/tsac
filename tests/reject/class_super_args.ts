// error: Expected 1 arguments, but got 0.
class A {
  declare x: number;
  constructor(x: number) {
    this.x = x;
  }
}
class B extends A {
  constructor() {
    super();
  }
}
console.log(new B().x);
