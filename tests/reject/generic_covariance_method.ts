// error: method 'addAll' cannot be called through a value of type 'Box<Animal>' outside the methods of its class
class Animal {}
class Dog extends Animal {}
class Box<T> {
  declare items: T[];
  constructor() {
    this.items = [];
  }
  addAll(xs: T[]): void {
    for (const x of xs) this.items.push(x);
  }
}
const animals: Box<Animal> = new Box<Dog>();
animals.addAll([new Animal()]);
