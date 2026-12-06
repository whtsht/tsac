// error: Duplicate identifier 'm'.
class A {
  static m(): number {
    return 1;
  }
  static m(): number {
    return 2;
  }
}
console.log(A.m());
