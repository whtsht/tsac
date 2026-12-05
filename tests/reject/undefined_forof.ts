// error: Object is possibly 'undefined'.
// tsc: reject
function f(a: number[] | undefined): void {
  for (const x of a) console.log(x);
}
f([1]);
