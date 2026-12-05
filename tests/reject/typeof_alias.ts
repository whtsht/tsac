// error: property 'length' is not supported on type 'number'
// tsc: reject
// An aliased typeof condition narrows x to number
function f(x: number | string): number {
  const isNumber = typeof x === "number";
  if (isNumber) return x.length;
  return 0;
}
console.log(f(1));
