// error: classes cannot be used as values (only 'new A(...)' and calls of static methods
class A {
  static m(): number {
    return 1;
  }
}
const f = A.m;
console.log(typeof f);
