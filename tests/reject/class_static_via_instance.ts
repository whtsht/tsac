// error: Property 'm' does not exist on type 'A'.
class A {
  static m(): number {
    return 1;
  }
}
console.log(new A().m());
