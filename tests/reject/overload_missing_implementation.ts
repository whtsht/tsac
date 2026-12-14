// error: Function implementation is missing or not immediately following the declaration.
class A {
  f(x: number): number;
  g(): number {
    return 0;
  }
}
console.log(new A().g());
