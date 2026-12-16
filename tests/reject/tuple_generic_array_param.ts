// error: Argument of type '[number, string]' is not assignable to parameter of type '(number | string)[]'.
function fillWith<T>(xs: T[], x: T): void {
  xs.fill(x);
}
function go(t: [number, string], s: number | string): number {
  fillWith(t, s);
  return t[0] * 2;
}
console.log(go([1, "a"], "s"));
