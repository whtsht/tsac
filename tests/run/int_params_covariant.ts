// show(asDog(p), 0.25) runs Box<Puppy>.twice through a call that names Box<Animal>.twice, whose vtable slot
// has another root method; the range analysis must give 0.25 to x of Box<Puppy>.twice (see
// src/opt/range.ts). The arrow function keeps twice from being inlined.
class Animal {}
class Dog extends Animal {}
class Puppy extends Dog {}
class Box<T> {
  twice(x: number): number {
    const f = (y: number): number => y * 2;
    return f(0) + x * 2;
  }
}
function show(b: Box<Animal>, x: number): number {
  return b.twice(x);
}
function asDog(b: Box<Dog>): Box<Dog> {
  return b;
}
const p = new Box<Puppy>();
console.log(p.twice(1));
console.log(show(new Box<Animal>(), 0.25));
console.log(show(asDog(p), 0.25));
