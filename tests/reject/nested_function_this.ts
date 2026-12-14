// error: 'this' implicitly has type 'any' because it does not have a type annotation.
class A {
  declare x: number;
  constructor() {
    this.x = 1;
  }
  get(): number {
    function inner(): number {
      return this.x;
    }
    return inner();
  }
}
console.log(new A().get());
