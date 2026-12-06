// error: 'super' must be called before accessing 'this' in the constructor of a derived class.
class A {
  declare x: number;
  constructor(x: number) {
    this.x = x;
  }
}
class B extends A {
  constructor() {
    super(this.x);
  }
}
console.log(new B().x);
