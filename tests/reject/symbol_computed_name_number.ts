// error: A computed property name must be of type 'symbol'.
const N = 1;
class C {
  [N](): number {
    return 1;
  }
}
console.log(new C() === undefined);
