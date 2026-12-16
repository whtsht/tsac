// error: A computed property name must be a constant declared at the top level as Symbol()
const A = Symbol.for("k");
const B = Symbol.for("k");
class Base {
  [A](): string {
    return "base";
  }
}
class Sub extends Base {
  [B](): string {
    return "sub";
  }
}
const b: Base = new Sub();
console.log(b[A]());
