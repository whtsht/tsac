// error: reading an element narrowed to 'number' is not supported here
// tsc: accept
// a[0] is read before drop(a) removes it, and tsc narrows a[0] to number by the comparison
function drop(b: number[]): number {
  b.pop();
  return 1;
}
function f(a: number[]): number {
  if (a[0] === drop(a)) return a[0] + 1;
  return 0;
}
console.log(f([1]));
