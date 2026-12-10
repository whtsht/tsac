// error: This member cannot have an 'override' modifier because its containing class 'A' does not extend another class.
class A {
  override toString(): string {
    return "a";
  }
}
console.log("" + new A());
