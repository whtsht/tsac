// error: This member cannot have an 'override' modifier because it is not declared in the base class 'A'.
class A {}
class B extends A {
  override m(): number {
    return 2;
  }
}
console.log(new B().m());
