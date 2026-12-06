// error: assigning to a variable declared outside of the arrow function is not supported yet
function f(xs: number[]): number {
  let total = 0;
  xs.forEach((x) => {
    total += x;
  });
  return total;
}
console.log(f([1, 2]));
