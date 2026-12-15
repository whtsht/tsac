// error: instanceof with the generic class 'Box' is not supported yet
class Box<T> {
  value: T;
  constructor(value: T) {
    this.value = value;
  }
}
const b = new Box<number>(1);
console.log(b instanceof Box);
