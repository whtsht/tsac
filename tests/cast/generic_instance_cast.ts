class Animal {}
class Dog extends Animal {}
class Box<T> {
  declare item: T | undefined;
  constructor() {
    this.item = undefined;
  }
}
const u: unknown = new Box<Dog>();
console.log("box", (u as Box<Dog>).item === undefined);
const a = u as Box<Animal>;
