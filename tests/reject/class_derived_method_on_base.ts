// error: Property 'bark' does not exist on type 'A'.
class A {}
class B extends A {
  bark(): string {
    return "woof";
  }
}
const a: A = new B();
console.log(a.bark());
