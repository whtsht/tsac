// error: 'a' has type 'never' here
// tsc: reject
function f(a: number[]): void {
  if (a === undefined) {
    for (const x of a) console.log(x);
  }
}
f([1]);
