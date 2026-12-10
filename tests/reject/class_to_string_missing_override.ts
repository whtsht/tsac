// error: This member must have an 'override' modifier because it overrides a member in the base class 'A'.
class A {}
class B extends A {
  toString(): string {
    return "b";
  }
}
console.log("" + new B());
