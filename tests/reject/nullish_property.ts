// error: Object is possibly 'null' or 'undefined'.
function f(n: { a: number } | null | undefined): number {
  return n.a;
}
console.log(f(null));
