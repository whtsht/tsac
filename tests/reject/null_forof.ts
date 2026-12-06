// error: Object is possibly 'null'.
function sum(xs: number[] | null): number {
  let s = 0;
  for (const x of xs) s += x;
  return s;
}
console.log(sum([1]));
