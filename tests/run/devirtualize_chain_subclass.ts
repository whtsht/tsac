// A Sub<Dog> reaches show through Sub<Animal>, a subclass of Box<Animal>; devirtualization must keep the
// call b.name() through the vtable (see recordCovariantSources in src/checker/variance.ts)
class Animal {}
class Dog extends Animal {}
class Box<T> {
  name(): string {
    return "box";
  }
}
class Sub<T> extends Box<T> {
  override name(): string {
    return "sub";
  }
}
function show(b: Box<Animal>): void {
  console.log(b.name());
}
function viaSub(s: Sub<Animal>): void {
  s.name();
  show(s);
}
show(new Box<Animal>());
viaSub(new Sub<Dog>());
