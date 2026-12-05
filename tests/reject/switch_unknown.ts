// error: switching on a value of type 'unknown' is not supported
// tsc: accept
function f(x: unknown): number {
  switch (x) {
    case 1:
      return 1;
  }
  return 0;
}
console.log(f(1));
