// An instance of a derived class passes `as` to its base class, and an instance of the base class does
// not pass `as` to the derived class
class Base {
  declare n: number;
  constructor(n: number) {
    this.n = n;
  }
}
class Derived extends Base {}
function make(derived: boolean): unknown {
  return derived ? new Derived(1) : new Base(2);
}
console.log((make(true) as Base).n, (make(true) as Derived).n, (make(false) as Base).n);
const d = make(false) as Derived;
