// error: redeclaring property 'x' of base class 'A' is not supported yet
class A {
  declare x: number;
  constructor() {
    this.x = 1;
  }
}
class B extends A {
  declare x: number;
}
console.log(new B().x);
