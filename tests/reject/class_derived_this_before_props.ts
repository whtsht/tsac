// error: 'this' cannot be used here because property 'y' is not definitely assigned
class A {
  m(): number {
    return 1;
  }
}
class B extends A {
  declare y: number;
  constructor() {
    super();
    console.log(this.m());
    this.y = 2;
  }
  override m(): number {
    return this.y;
  }
}
console.log(new B().y);
