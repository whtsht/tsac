// error: A parameter initializer is only allowed in a function or constructor implementation.
class A {
  f(x: number = 1): number;
  f(x: number): number {
    return x;
  }
}
console.log(new A().f(2));
