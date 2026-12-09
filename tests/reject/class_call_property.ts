// error: This expression is not callable.
class A {
  declare x: number;
  constructor() {
    this.x = 1;
  }
}
console.log(new A().x());
