// error: property 'y' must be declared with 'declare' and accept undefined, because the constructor of base class 'A' lets 'this' escape
class A {
  constructor() {
    this.show();
  }
  show(): void {}
}
class B extends A {
  declare y: number;
  constructor() {
    super();
    this.y = 1;
  }
  override show(): void {
    console.log(this.y + 1);
  }
}
console.log(new B().y);
