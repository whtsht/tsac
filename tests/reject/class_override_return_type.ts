// error: method 'B.m' must have the parameter types and the return type of the method 'A.m'
class A {
  m(): number | undefined {
    return undefined;
  }
}
class B extends A {
  override m(): number {
    return 1;
  }
}
console.log(new B().m());
