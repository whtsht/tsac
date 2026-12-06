// error: 's' has type 'never' here
function f(s: string): number {
  if (s === undefined) return s.length;
  return 0;
}
console.log(f("a"));
