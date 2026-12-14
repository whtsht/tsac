function f(n: number): number {
  return f(n + 1) + 1;
}
console.log("start");
console.log(f(0));
