class Animal {}
class Mid extends Animal {}
class Dog extends Animal {}
class Puppy extends Mid {}
class Holder {
  declare v: number;
  constructor(v: number) {
    this.v = v;
  }
}
const kept: Holder[] = [];
class Box<T> {
  keep(h: Holder): void {}
}
class DogBox extends Box<Dog> {
  override keep(h: Holder): void {
    kept.push(h);
  }
}
class PuppyBox extends Box<Puppy> {
  override keep(h: Holder): void {}
}
function viaMid(b: Box<Mid>): void {
  const x: Box<Animal> = b;
}
viaMid(new PuppyBox());
function make(): Box<Animal> {
  return new DogBox();
}
function keepAll(a: Box<Animal>): void {
  for (let i = 0; i < 3; i++) a.keep(new Holder(i));
}
keepAll(make());
for (const h of kept) console.log(h.v);
