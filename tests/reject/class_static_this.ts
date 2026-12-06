// error: 'this' in a static method is not supported
class A {
  static m(): number {
    return this.n();
  }
  static n(): number {
    return 1;
  }
}
console.log(A.m());
