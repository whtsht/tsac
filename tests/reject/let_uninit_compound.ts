// error: Variable 'n' is used before being assigned.
function f(): number {
  let n: number;
  n += 1;
  return n;
}
console.log(f());
