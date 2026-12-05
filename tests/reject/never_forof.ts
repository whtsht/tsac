// error: Type 'never' must have a '[Symbol.iterator]()' method
// tsc: reject
function f(a: number[]): void {
  if (a === undefined) {
    for (const x of a) console.log(x);
  }
}
f([1]);
