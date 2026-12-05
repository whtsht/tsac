// error: Function lacks ending return statement
// tsc: reject
// A for-of loop can end without running its body, so the end of the function is reachable
function first(a: number[]): number {
  for (const x of a) return x;
}
console.log(first([1]));
