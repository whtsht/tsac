// error: Argument of type
class A {
  n: number = 0;
  set size(v: number) {
    this.n = v;
  }
}
new A().size = "big";
