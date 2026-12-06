// error: method 'B.m' must have the parameter types and the return type of the method 'A.m'
class A {
  m(x: number): number {
    return x;
  }
}
class B extends A {
  override m(x: number, y?: number): number {
    return y === undefined ? x : y;
  }
}
const a: A = new B();
console.log(a.m(1));
