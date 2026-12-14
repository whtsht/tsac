// error: overriding only the 'get' accessor of 'size' is not supported
class A {
  n: number = 0;
  get size(): number {
    return this.n;
  }
  set size(v: number) {
    this.n = v;
  }
}
class B extends A {
  override get size(): number {
    return 2;
  }
}
const b = new B();
b.size = 3;
