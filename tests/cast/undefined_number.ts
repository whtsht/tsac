// `as` from number | undefined to number when the value is undefined
function find(a: number[], x: number): number | undefined {
  for (const v of a) {
    if (v === x) return v;
  }
  return undefined;
}
console.log(find([1, 2], 2) as number);
const missing = find([1, 2], 3) as number;
