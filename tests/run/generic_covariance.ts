// An instance of a generic class for a derived class is used where an instance for its base class is
// expected; reads and checked writes through it see the elements of the derived class
class Animal {
  name(): string {
    return "animal";
  }
}
class Dog extends Animal {
  override name(): string {
    return "dog";
  }
  bark(): string {
    return "woof";
  }
}
class Box<T> {
  declare items: T[];
  constructor(first: T) {
    this.items = [first];
  }
  add(item: T): void {
    this.items.push(item);
  }
  first(): T | undefined {
    return this.items[0];
  }
  forEach(fn: (item: T) => void): void {
    for (const item of this.items) fn(item);
  }
}
class DogBox extends Box<Dog> {}

function names(b: Box<Animal>): string {
  let out = "";
  b.forEach((a) => {
    out += a.name() + " ";
  });
  return out;
}

const dogs = new Box<Dog>(new Dog());
const animals: Box<Animal> = dogs;
animals.add(new Dog());
console.log("names", names(dogs), names(new DogBox(new Dog())));
const f = animals.first();
console.log("first", f === undefined ? "none" : f.name());
dogs.forEach((d) => console.log("bark", d.bark()));
const nested: Box<Box<Animal>> = new Box<Box<Dog>>(dogs);
const inner = nested.first();
console.log("nested", inner === undefined ? "none" : names(inner));
