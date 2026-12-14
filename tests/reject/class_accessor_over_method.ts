// error: Class 'A' defines instance member function 'size', but extended class 'B' defines it as instance member accessor.
class A {
  size(): number {
    return 1;
  }
}
class B extends A {
  override get size(): number {
    return 2;
  }
}
console.log(new B().size);
