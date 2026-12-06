// error: method 'B.m' must have the parameter types and the return type of the method 'A.m'
class A {
  m(x: number): number {
    return x;
  }
}
class B extends A {
  override m(x: number | string): number {
    return typeof x === "number" ? x : 0;
  }
}
console.log(new B().m(1));
