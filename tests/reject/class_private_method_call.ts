// error: Property 'helper' is private and only accessible within class 'A'.
class A {
  private helper(): number {
    return 1;
  }
}
console.log(new A().helper());
