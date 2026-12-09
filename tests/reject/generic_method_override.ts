// error: overriding a generic method or with a generic method is not supported yet
class A {
  pick<T>(x: T): T {
    return x;
  }
}
class B extends A {
  override pick<T>(x: T): T {
    return x;
  }
}
console.log(new B().pick(1));
