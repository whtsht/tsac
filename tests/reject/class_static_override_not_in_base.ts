// error: This member cannot have an 'override' modifier because it is not declared in the base class 'A'.
class A {
  m(): number {
    return 1;
  }
}
class B extends A {
  static override m(): number {
    return 2;
  }
}
console.log(B.m());
