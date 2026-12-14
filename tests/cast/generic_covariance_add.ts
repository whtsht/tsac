class Animal {}
class Dog extends Animal {}
class Cat extends Animal {}
class Box<T> {
  declare items: T[];
  constructor() {
    this.items = [];
  }
  add(item: T): void {
    this.items.push(item);
  }
}
const dogs = new Box<Dog>();
const animals: Box<Animal> = dogs;
animals.add(new Dog());
console.log("added", dogs.items.length);
animals.add(new Cat());
