// error: generics are not supported yet
class Box<T> {
  declare value: T;
  constructor(value: T) {
    this.value = value;
  }
}
console.log(typeof Box);
