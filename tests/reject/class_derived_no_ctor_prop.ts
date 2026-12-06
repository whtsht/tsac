// error: Property 'y' has no initializer and is not definitely assigned in the constructor.
class A {}
class B extends A {
  declare y: number;
}
console.log(new B().y);
