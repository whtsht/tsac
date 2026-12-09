// error: type arguments without type parameters are not supported yet
class Box<T> {
  declare value: T;
  constructor(value: T) {
    this.value = value;
  }
}
const b = new Box(1);
console.log(b.value);
