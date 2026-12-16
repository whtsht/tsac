// error: A computed property name must be a constant
let S = Symbol();
class C {
  [S](): number {
    return 1;
  }
}
console.log(new C() === undefined);
