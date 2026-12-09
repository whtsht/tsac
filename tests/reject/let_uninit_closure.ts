// error: Variable 'n' is used before being assigned.
// n is not assigned where the arrow function is created (tsc does not check reads in arrow functions)
function f(): number {
  let n: number;
  const g = () => n;
  n = 1;
  return g();
}
console.log(f());
