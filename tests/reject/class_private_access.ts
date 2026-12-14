// error: Property 'secret' is private and only accessible within class 'A'.
class A {
  private secret: number = 1;
}
class B extends A {
  peek(): number {
    return this.secret;
  }
}
console.log(new B().peek());
