// error: method 'Wrapper.put' must have the parameter types and the return type of the method 'Box.put' that it overrides
class Box<T> {
  declare value: T | null;
  constructor() {
    this.value = null;
  }
  put(x: T): void {
    this.value = x;
  }
}
class Wrapper<T> extends Box<T[]> {
  override put(x: T): void {
    this.value = [x];
  }
}
console.log("declared");
