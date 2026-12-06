// error: Expected 1 arguments, but got 0.
class A {
  m(x: number): number {
    return x;
  }
}
console.log(new A().m());
