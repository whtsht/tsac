// error: Cannot assign to 'n' because it is a constant.
function f(): number {
  const n = 1;
  const g = (): void => {
    n = 2;
  };
  g();
  return n;
}
console.log(f());
