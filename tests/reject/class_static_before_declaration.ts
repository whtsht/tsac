// error: Class 'A' used before its declaration.
console.log(A.m());
class A {
  static m(): number {
    return 1;
  }
}
