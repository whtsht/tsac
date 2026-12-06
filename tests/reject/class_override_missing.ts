// error: This member must have an 'override' modifier because it overrides a member in the base class 'A'.
class A {
  m(): number {
    return 1;
  }
}
class B extends A {
  m(): number {
    return 2;
  }
}
console.log(new B().m());
