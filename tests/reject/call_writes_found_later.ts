// error: Operator '+' cannot be applied to types 'number | undefined' and 'number'.
class Box {
  v: number | undefined;
  w: Box | undefined;
  constructor() {
    this.v = 1;
    this.w = undefined;
  }
  touch(n: number): number {
    return n;
  }
}
function noop(): void {}
function clearV(b: Box): number {
  b.v = undefined;
  return 0;
}
function g(b: Box): number {
  if (b.w !== undefined) {
    noop();
    return b.w.touch(clearV(b));
  }
  return 0;
}
function f(b: Box): number {
  if (b.v !== undefined) {
    g(b);
    return b.v + 1;
  }
  return 0;
}
console.log(f(new Box()));
