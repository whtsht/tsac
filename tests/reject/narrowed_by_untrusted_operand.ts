// error: Type 'number | undefined' is not assignable to type 'number'.
interface Box {
  p: number | undefined;
}
function clear(b: Box): void {
  b.p = undefined;
}
function f(b: Box, x: number | undefined): number {
  if (b.p !== undefined) {
    clear(b);
    if (x === b.p) return x;
  }
  return 0;
}
console.log(f({ p: 1 }, undefined));
