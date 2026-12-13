// A PuppyBox reaches show through Box<Dog>, an instance of Box that has no class; devirtualization must
// keep the call b.name() through the vtable (see recordCovariantSources in src/checker/variance.ts)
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
function asDog(b: Box<Dog>): Box<Dog> {
  return b;
}
show(new Box<Animal>());
show(asDog(new PuppyBox()));
