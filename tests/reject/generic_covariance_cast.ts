// error: 'as' to an instance type of a generic class with a class among its type arguments is not supported yet
class Animal {}
class Dog extends Animal {}
class Box<T> {
  declare item: T | undefined;
  constructor() {
    this.item = undefined;
  }
}
const u: unknown = new Box<Dog>();
console.log("box", (u as Box<Animal>).item === undefined);
