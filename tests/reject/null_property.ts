// error: Object is possibly 'null'.
function f(n: { a: number } | null): number {
  return n.a;
}
console.log(f(null));
