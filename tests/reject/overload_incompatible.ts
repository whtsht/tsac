// error: This overload signature is not compatible with its implementation signature.
class A {
  f(x: string): number;
  f(x: number): number {
    return x;
  }
}
console.log(new A().f("a"));
