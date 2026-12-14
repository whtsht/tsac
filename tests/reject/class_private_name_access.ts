// error: Property '#x' is not accessible outside class 'A' because it has a private identifier.
class A {
  #x: number = 1;
}
class B {
  #x: number = 2;
  read(a: A): number {
    return a.#x;
  }
}
console.log(new B().read(new A()));
