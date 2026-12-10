// error: property 'items' cannot be read through a value of type 'Box<Animal>' outside the methods of its class
class Animal {}
class Dog extends Animal {}
class Box<T> {
  declare items: T[];
  constructor() {
    this.items = [];
  }
}
const animals: Box<Animal> = new Box<Dog>();
animals.items.push(new Animal());
