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
