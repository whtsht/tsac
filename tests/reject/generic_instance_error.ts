// error: This comparison appears to be unintentional because the types 'string' and '1' have no overlap. (in the instance 'Box<string>')
class Box<T> {
  declare value: T;
  constructor(value: T) {
    this.value = value;
  }
  isOne(): boolean {
    return this.value === 1;
  }
}
console.log(new Box("a").isOne());
