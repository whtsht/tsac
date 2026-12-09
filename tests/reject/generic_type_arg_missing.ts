// error: Generic type 'Box<T>' requires 1 type argument(s).
class Box<T> {
  declare value: T;
  constructor(value: T) {
    this.value = value;
  }
}
function f(b: Box): number {
  return 1;
}
console.log("declared");
