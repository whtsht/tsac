// error: method 'B.m' must have the parameter types and the return type of the method 'A.m'
class A {
  static m(): number {
    return 1;
  }
}
class B extends A {
  static override m(): string {
    return "b";
  }
}
console.log(B.m());
