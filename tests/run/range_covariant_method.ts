class Animal {}
class Dog extends Animal {}
class Box<T> {
  twice(x: number): number {
    const f = (y: number): number => y * 2;
    return f(0) + x * 2;
  }
}
function viaBase(b: Box<Animal>, x: number): number {
  return b.twice(x);
}
console.log(new Box<Dog>().twice(1));
console.log(viaBase(new Box<Animal>(), 0.25));
console.log(viaBase(new Box<Dog>(), 0.25));
