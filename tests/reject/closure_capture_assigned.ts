// error: arrow functions cannot capture variables that are assigned after their declaration yet ('n')
// The value of n can change after the function value is created, so a copy would not give the
// JavaScript result
function f(): number {
  let n = 1;
  const g = () => n;
  n = 2;
  return g();
}
console.log(f());
