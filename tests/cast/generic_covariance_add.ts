// Adding an instance of another class through an instance for a base class throws a TypeError, since the
// instance for Dog would then hold an element that is not a Dog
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
