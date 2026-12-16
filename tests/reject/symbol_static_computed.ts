// error: static members with computed names are not supported yet
const S = Symbol();
class C {
  static [S](): number {
    return 1;
  }
}
console.log(new C() === undefined);
