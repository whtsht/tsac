// error: Operator '+' cannot be applied to types 'number | undefined' and 'number'.
// outer() writes no property itself, but it calls inner(), which writes p
interface Box {
  p: number | undefined;
}
function inner(b: Box): void {
  b.p = undefined;
}
function outer(b: Box): void {
  inner(b);
}
function f(b: Box): number {
  if (b.p !== undefined) {
    outer(b);
    return b.p + 1;
  }
  return 0;
}
console.log(f({ p: 1 }));
