// error: Duplicate identifier 'x'.
class A {
  declare x: number;
  constructor() {
    this.x = 1;
  }
  x(): number {
    return 1;
  }
}
console.log(new A().x);
