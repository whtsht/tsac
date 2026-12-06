// error: property 'x' of class 'A' is not a method
class A {
  declare x: number;
  constructor() {
    this.x = 1;
  }
}
console.log(new A().x());
