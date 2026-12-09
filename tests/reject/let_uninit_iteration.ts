// error: Variable 'n' is used before being assigned.
// Each iteration creates a new n, which the second iteration has not assigned
function f(): number {
  for (let i = 0; i < 2; i++) {
    let n: number;
    if (i === 0) n = 5;
    else return n;
  }
  return 0;
}
console.log(f());
