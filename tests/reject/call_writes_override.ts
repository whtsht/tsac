// error: Operator '+' cannot be applied to types 'number | undefined' and 'number'.
// read() of Base writes nothing, but the call b.read() can run read() of Derived, which writes p
class Base {
  p: number | undefined;
  constructor() {
    this.p = 1;
  }
  read(): number {
    return 0;
  }
}
class Derived extends Base {
  override read(): number {
    this.p = undefined;
    return 1;
  }
}
function f(b: Base): number {
  if (b.p !== undefined) {
    b.read();
    return b.p + 1;
  }
  return 0;
}
console.log(f(new Derived()));
