// error: 'super' is only supported in a call 'super(...)' in a constructor
class A {
  m(): number {
    return 1;
  }
}
class B extends A {
  override m(): number {
    return super.m() + 1;
  }
}
console.log(new B().m());
