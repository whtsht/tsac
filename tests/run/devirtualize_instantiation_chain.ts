// A DogBox and a Sub<Dog> run Box<Dog>.show, and its call of kind runs another method for each. The
// Sub<Dog> reaches a value of type Box<Mammal> through Sub<Mammal>.
class Animal {}
class Mammal extends Animal {}
class Dog extends Mammal {}
class Box<T> {
  kind(): string {
    return "box";
  }
  show(): string {
    return this.kind();
  }
}
class Sub<T> extends Box<T> {}
class DogBox extends Box<Dog> {
  override kind(): string {
    return "dogbox";
  }
}
class MammalBox extends Box<Mammal> {
  override show(): string {
    return "mammalbox";
  }
}
const a: Box<Animal> = new DogBox();
const unused: Box<Animal> = new Box<Animal>();
console.log(a.show());
function show2(b: Box<Mammal>): string {
  return b.show();
}
function viaSub(s: Sub<Mammal>): string {
  return show2(s);
}
console.log(show2(new Box<Mammal>()));
console.log(show2(new MammalBox()));
console.log(viaSub(new Sub<Dog>()));
