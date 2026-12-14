// error: declarations directly in a case clause are not supported
function f(x: number): number {
  switch (x) {
    case 1:
      const y = 2;
      return y;
  }
  return 0;
}
console.log(f(1));
