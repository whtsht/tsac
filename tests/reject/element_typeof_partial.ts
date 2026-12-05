// error: reading an element narrowed to 'number | undefined' is not supported
// tsc: accept
// Without the string member, the type does not cover a string element added later
function f(a: (number | string)[]): number {
  if (typeof a[0] !== "string") {
    const n = a[0];
    return n ?? 0;
  }
  return 0;
}
console.log(f([1]));
