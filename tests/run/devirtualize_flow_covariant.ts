// The DogBox in a reaches Box<Dog>.show through a call that names Box<Animal>.show, whose vtable slot has
// another root method; the flow analysis of devirtualization must give DogBox to this of Box<Dog>.show,
// so that this.kind() stays a call through the vtable (see src/opt/devirt.ts)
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
