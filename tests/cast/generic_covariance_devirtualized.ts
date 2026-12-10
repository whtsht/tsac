// A method call on a value of type Box<Animal> that holds a Box<Dog> runs the method of Box<Dog>, which
// checks its argument, also when instances of Box<Animal> are created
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
  count(): number {
    return this.items.length;
  }
}
const all = new Box<Animal>();
all.add(new Cat());
const dogs = new Box<Dog>();
const animals: Box<Animal> = dogs;
animals.add(new Dog());
console.log("added", all.count(), dogs.count());
animals.add(new Cat());
