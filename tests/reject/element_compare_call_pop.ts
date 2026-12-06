// error: Operator '+' cannot be applied to types 'number | undefined' and 'number'.
// tsc: accept
// a[0] is read before drop(a) removes it, so the comparison does not narrow a[0] (tsc narrows it to
// number)
function drop(b: number[]): number {
  b.pop();
  return 1;
}
function f(a: number[]): number {
  if (a[0] === drop(a)) return a[0] + 1;
  return 0;
}
console.log(f([1]));
