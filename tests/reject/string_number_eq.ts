// error: types 'string' and 'number' have no overlap
function f(s: string, n: number): boolean {
  return s === n;
}
console.log(f("1", 1));
