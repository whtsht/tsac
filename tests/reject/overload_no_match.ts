// error: No overload matches this call.
class A {
  f(x: number): number;
  f(x: string): number;
  f(x: number | string): number {
    return 0;
  }
}
console.log(new A().f(true));
