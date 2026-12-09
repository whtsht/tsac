// error: 'this' cannot be used here because property 'x' is not definitely assigned
// B overrides m, and new B() runs B.m from the constructor of A, before B assigns y
class A {
  declare x: number;
  constructor() {
    this.m();
    this.x = 1;
  }
  m(): void {}
}
class B extends A {
  declare y: number;
  constructor() {
    super();
    this.y = 2;
  }
  override m(): void {
    console.log(this.y);
  }
}
new B();
