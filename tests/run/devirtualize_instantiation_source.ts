// A DogBox reaches a value of type Box<Animal> and runs Box<Dog>.show, which calls DogBox.kind. A
// PuppyBox reaches a value of type Box<Animal> through Box<Mid>, of which no object is created.
class Animal {}
class Dog extends Animal {}
class Mid extends Animal {}
class Puppy extends Mid {}
class Box<T> {
  kind(): string {
    return "box";
  }
  show(): string {
    return this.kind();
  }
}
class DogBox extends Box<Dog> {
  override kind(): string {
    return "dogbox";
  }
}
class PuppyBox extends Box<Puppy> {
  override show(): string {
    return "puppybox";
  }
}
function viaMid(b: Box<Mid>): void {
  const x: Box<Animal> = b;
}
viaMid(new PuppyBox());
console.log(new Box<Dog>().show());
const a: Box<Animal> = new DogBox();
console.log(a.show());
