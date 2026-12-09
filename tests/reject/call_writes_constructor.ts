// error: Operator '+' cannot be applied to types 'number | undefined' and 'number'.
// The constructor of Clearer writes p of its argument
interface Box {
  p: number | undefined;
}
class Clearer {
  n: number;
  constructor(b: Box) {
    b.p = undefined;
    this.n = 0;
  }
}
function f(b: Box): number {
  if (b.p !== undefined) {
    new Clearer(b);
    return b.p + 1;
  }
  return 0;
}
console.log(f({ p: 1 }));
