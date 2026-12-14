// error: 'this' cannot be used here because property 'x' is not definitely assigned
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
