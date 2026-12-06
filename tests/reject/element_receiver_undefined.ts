// error: Object is possibly 'undefined'.
function f(a: number[] | undefined): void {
  console.log(a[0]);
}
f([1]);
