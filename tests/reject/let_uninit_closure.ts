// error: Variable 'n' is used before being assigned.
function f(): number {
  let n: number;
  const g = () => n;
  n = 1;
  return g();
}
console.log(f());
