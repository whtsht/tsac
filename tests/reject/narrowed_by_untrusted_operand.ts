// error: reading a variable narrowed to 'number' is not supported here
// tsc: accept
// tsc keeps `b.p: number` after clear, so x === b.p would narrow x to number while both are undefined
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
