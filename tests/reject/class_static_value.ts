// error: static methods can only be called ('A.m(...)')
class A {
  static m(): number {
    return 1;
  }
}
const f = A.m;
console.log(typeof f);
