type P = { x: number };
type Q = { x: number };
class Box<T> {
  m(): string {
    return "box";
  }
}
class PBox extends Box<P> {
  override m(): string {
    return "pbox";
  }
}
function viaAlias(b: Box<Q>): string {
  return b.m();
}
function viaLiteral(b: Box<{ x: number }>): string {
  return b.m();
}
const b: Box<{ x: number }> = new PBox();
console.log(b.m());
console.log(new Box<{ x: number }>().m());
console.log(viaAlias(new Box<P>()));
console.log(viaLiteral(new Box<Q>()));
console.log(viaAlias(new PBox()));
