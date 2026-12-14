// error: compound assignment to an accessor property is not supported yet
class A {
  n: number = 0;
  get size(): number {
    return this.n;
  }
  set size(v: number) {
    this.n = v;
  }
}
const a = new A();
a.size += 1;
