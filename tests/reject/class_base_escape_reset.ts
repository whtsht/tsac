// error: property 'y' must be declared with 'declare' and accept undefined, because the constructor of base class 'A' lets 'this' escape
class A {
  constructor() {
    this.init();
  }
  init(): void {}
}
class B extends A {
  y: number | undefined;
  override init(): void {
    this.y = 1;
  }
}
console.log(new B().y);
