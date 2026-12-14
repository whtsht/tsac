class Animal {}
class Dog extends Animal {}
class Puppy extends Dog {}
class Box<T> {
  name(): string {
    return "box";
  }
}
class PuppyBox extends Box<Puppy> {
  override name(): string {
    return "puppybox";
  }
}
function show(b: Box<Animal>): void {
  console.log(b.name());
}
class Holder<T> {
  b: Box<T>;
  constructor(b: Box<T>) {
    this.b = b;
  }
}
show(new Box<Animal>());
const h: Holder<Animal> = new Holder<Puppy>(new PuppyBox());
show(h.b);
