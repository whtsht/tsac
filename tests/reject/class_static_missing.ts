// error: Property 'nothing' does not exist on type 'typeof A'.
class A {
  static m(): number {
    return 1;
  }
}
console.log(A.nothing());
