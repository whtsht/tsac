// error: Operator '+' cannot be applied to types 'number | undefined' and 'number'.
// run() calls a function value, which can write any property
interface Box {
  p: number | undefined;
}
function run(g: () => void): void {
  g();
}
function f(b: Box): number {
  if (b.p !== undefined) {
    run((): void => {
      b.p = undefined;
    });
    return b.p + 1;
  }
  return 0;
}
console.log(f({ p: 1 }));
