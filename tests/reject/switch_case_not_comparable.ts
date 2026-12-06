// error: Type 'string' is not comparable to type 'number'.
function f(x: number): number {
  switch (x) {
    case 1:
      return 1;
    case "a":
      return 2;
  }
  return 0;
}
console.log(f(1));
