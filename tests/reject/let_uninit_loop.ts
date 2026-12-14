// error: Variable 'last' is used before being assigned.
function f(xs: number[]): number {
  let last: number;
  for (const x of xs) last = x;
  return last;
}
console.log(f([1]));
