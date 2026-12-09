// error: 'new' of a generic class needs type arguments (tsac does not infer them yet)
class Box<T> {
  declare value: T;
  constructor(value: T) {
    this.value = value;
  }
  copy(): Box<T> {
    return new Box(this.value);
  }
}
console.log("declared");
