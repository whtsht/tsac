// error: case expressions with side effects are not supported
// tsc: accept
function g(): number {
  console.log("g");
  return 1;
}
function f(x: number): number {
  switch (x) {
    case g():
      return 1;
  }
  return 0;
}
console.log(f(1));
