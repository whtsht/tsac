// error: Operator '*' cannot be applied to types 'unknown' and 'number'.
try {
  console.log(1);
} catch (e) {
  console.log(e * 2);
}
