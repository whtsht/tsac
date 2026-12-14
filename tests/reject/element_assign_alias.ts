// error: Operator '+' cannot be applied to types 'number | undefined' and 'number'.
const b: (number | undefined)[] = [1];
const c = b;
if (c[0] !== undefined) {
  b[0] = undefined;
  console.log(c[0] + 1);
}
