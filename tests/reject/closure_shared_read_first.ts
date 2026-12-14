// error: Object is possibly 'null'.
function f(xs: number[]): number {
  let x: string | null = "a";
  if (x !== null) {
    xs.forEach((n) => {
      console.log(x);
      x = null;
    });
    return x.length;
  }
  return 0;
}
console.log(f([1]));
