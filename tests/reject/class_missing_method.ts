// error: Property 'n' does not exist on type 'A'.
class A {
  m(): number {
    return 1;
  }
}
console.log(new A().n());
