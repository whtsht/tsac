// error: 's' has type 'never' here
// tsc: reject
function f(s: string): number {
  if (s === undefined) return s.length;
  return 0;
}
console.log(f("a"));
