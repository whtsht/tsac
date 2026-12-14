// error: Duplicate identifier 'size'.
class A {
  size: number = 0;
}
class B extends A {
  override get size(): number {
    return 2;
  }
}
console.log(new B().size);
