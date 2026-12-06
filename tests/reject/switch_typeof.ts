// error: switch on 'typeof' is not supported
function f(x: number | string): number {
  switch (typeof x) {
    case "number":
      return x;
  }
  return 0;
}
console.log(f(1));
