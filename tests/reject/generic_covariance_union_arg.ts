// error: Type 'Box<Dog | undefined>' is not assignable to type 'Box<Animal | undefined>'.
class Animal {}
class Dog extends Animal {}
class Box<T> {
  declare item: T;
  constructor(item: T) {
    this.item = item;
  }
}
const animals: Box<Animal | undefined> = new Box<Dog | undefined>(undefined);
console.log("box", animals.item === undefined);
