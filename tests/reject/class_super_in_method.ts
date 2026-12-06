// error: Super calls are not permitted outside constructors or in nested functions inside constructors.
class A {}
class B extends A {
  m(): void {
    super();
  }
}
new B().m();
