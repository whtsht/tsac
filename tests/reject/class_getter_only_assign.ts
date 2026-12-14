// error: Cannot assign to 'size' because it is a read-only property.
class A {
  get size(): number {
    return 1;
  }
}
const a = new A();
a.size = 2;
