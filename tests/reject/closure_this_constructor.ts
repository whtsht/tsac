// error: 'this' cannot be used here because property 'y' is not definitely assigned
// The function value can run after the constructor returns, or before y is assigned
class A {
  declare x: number;
  declare y: number;
  declare get: () => number;
  constructor() {
    this.x = 1;
    this.get = () => this.y;
    this.y = 2;
  }
}
console.log(new A().x);
