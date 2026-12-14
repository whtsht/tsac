// error: tsac requires the type arguments of instances of a generic class to be identical
class Animal {}
class Dog extends Animal {}
class Box<T> {
  declare items: T[];
  constructor() {
    this.items = [];
  }
}
function count(b: Box<Animal>): number {
  return b.items.length;
}
console.log(count(new Box<Dog>()));
