// error: Operator '+' cannot be applied to types 'number | undefined' and 'number'.
// An element write can reach the same array through another variable, so it discards the narrowing of
// every element reference (tsc keeps the narrowing of c[0] here, which is unsound).
const b: (number | undefined)[] = [1];
const c = b;
if (c[0] !== undefined) {
  b[0] = undefined;
  console.log(c[0] + 1);
}
