// error: Private field '#x' must be declared in an enclosing class.
class A {
  #x: number = 1;
}
const a = new A();
console.log(a.#x);
