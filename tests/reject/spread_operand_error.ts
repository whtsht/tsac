// error: Cannot find name 'missing'.
function sum(...r: number[]): number {
  let s = 0;
  for (const x of r) s += x;
  return s;
}
function pair(a: number, b: number): number {
  return a + b;
}
function twice(f: (v: number) => number): number[] {
  return [f(1), f(2)];
}
console.log(sum(...twice((v) => v + missing)));
console.log(pair(...twice((v) => v - missing)));
