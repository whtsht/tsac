// error: Type instantiation is excessively deep and possibly infinite.
class Box<T> {
  declare value: T;
  constructor(value: T) {
    this.value = value;
  }
  wrap(): number {
    const b = new Box([this.value]);
    return b.wrap();
  }
}
console.log(new Box(1).wrap());
