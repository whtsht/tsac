// error: 'override' is only supported on methods
class A {
  declare x: number;
  constructor() {
    this.x = 1;
  }
}
class B extends A {
  override x: number = 2;
}
console.log(new B().x);
