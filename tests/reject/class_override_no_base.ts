// error: This member cannot have an 'override' modifier because its containing class 'A' does not extend another class.
class A {
  override m(): number {
    return 2;
  }
}
console.log(new A().m());
