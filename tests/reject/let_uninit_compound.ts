// error: Variable 'n' is used before being assigned.
// A compound assignment reads the variable first
function f(): number {
  let n: number;
  n += 1;
  return n;
}
console.log(f());
