// error: Function lacks ending return statement
function first(a: number[]): number {
  for (const x of a) return x;
}
console.log(first([1]));
