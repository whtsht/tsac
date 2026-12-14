class Animal {}
class Dog extends Animal {}
class Base {
  m(): string {
    return "base";
  }
}
class Box<T> extends Base {
  kind(): string {
    return "box";
  }
  override m(): string {
    return this.kind();
  }
}
class AnimalBox extends Box<Animal> {
  override kind(): string {
    return "animalbox";
  }
}
class DogBox extends Box<Dog> {
  override m(): string {
    return "dogbox";
  }
}
class Cell<T> {
  declare v: T;
  constructor(v: T) {
    this.v = v;
  }
}
class Holder<T> {
  c: Cell<T>;
  constructor(c: Cell<T>) {
    this.c = c;
  }
}
function show(b: Box<Dog>): void {
  console.log(b.m());
}
const dc = new Cell<Box<Dog>>(new Box<Dog>());
const h: Holder<Box<Animal>> = new Holder<Box<Dog>>(dc);
h.c.v = new AnimalBox();
show(new DogBox());
console.log(new Box<Animal>().m());
show(dc.v);
