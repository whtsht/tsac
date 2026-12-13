// A method of an instantiation of a generic class runs for an object that reaches it through a value
// of another instantiation's type, so the calls in its body see the classes of that object and of the
// arguments
class Animal {
  name(): string {
    return "animal";
  }
}
class Dog extends Animal {
  override name(): string {
    return "dog";
  }
}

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
console.log(new Box<Dog>().show());
console.log(new Box<Animal>().show());
const a: Box<Animal> = new DogBox();
console.log(a.show());

class User<T> {
  use(a: Animal): string {
    return a.name();
  }
}
const dogs = new User<Dog>();
console.log(dogs.use(new Dog()));
const animals = new User<Animal>();
console.log(animals.use(new Animal()));
const viaBase: User<Animal> = dogs;
console.log(viaBase.use(new Animal()));
