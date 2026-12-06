// error: Expected 1 arguments, but got 2.
class A {
  static m(x: number): number {
    return x;
  }
}
console.log(A.m(1, 2));
