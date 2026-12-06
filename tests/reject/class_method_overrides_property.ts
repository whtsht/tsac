// error: Duplicate identifier 'x'.
class A {
  declare x: number;
  constructor() {
    this.x = 1;
  }
}
class B extends A {
  x(): number {
    return 2;
  }
}
console.log(typeof new B());
