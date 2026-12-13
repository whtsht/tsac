class Animal {}
class Dog extends Animal {}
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
function keepAll(b: Box<Animal>): void {
  for (let i = 0; i < 3; i++) b.keep(new Holder(i));
}
keepAll(new Box<Animal>());
keepAll(new DogBox());
for (const h of kept) console.log(h.v);
