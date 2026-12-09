// error: Generic type 'Box<T>' requires 1 type argument(s).
class Box<T> {
  declare value: T;
  constructor(value: T) {
    this.value = value;
  }
}
class Pair<A, B> {
  declare first: Box<A, B>;
  constructor(first: Box<A, B>) {
    this.first = first;
  }
}
console.log("declared");
