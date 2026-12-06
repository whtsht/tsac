// error: Property 'y' has no initializer and is not definitely assigned in the constructor.
class A {
  declare x: number;
  constructor() {
    this.x = 1;
  }
}
class B extends A {
  declare y: number;
  constructor() {
    super();
  }
}
console.log(new B().y);
