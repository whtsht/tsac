// error: Object is possibly 'undefined'.
// tsc: reject
function f(s: string | undefined): number {
  return s.length;
}
console.log(f("a"));
