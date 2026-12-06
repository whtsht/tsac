// throw new Error(message) ends the program with an uncaught Error after the earlier output
function check(n: number): number {
  if (n > 2) {
    throw new Error("n is too large: " + n);
  }
  return n * 2;
}
console.log(check(1));
console.log(check(2));
console.log(check(3));
console.log("not reached");
