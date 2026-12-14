// error: 'size' is defined as an accessor in class 'A', but is overridden here in 'B' as an instance property.
class A {
  get size(): number {
    return 1;
  }
}
class B extends A {
  size: number = 2;
}
console.log(new B().size);
