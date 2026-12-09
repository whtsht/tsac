// error: Cannot find name 'T'.
class Box<T> {
  declare value: T;
  constructor(value: T) {
    this.value = value;
  }
  static empty(x: T): number {
    return 0;
  }
}
console.log("declared");
