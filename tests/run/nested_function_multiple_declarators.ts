function run(): string {
  const a = twice(1), b = a + 1, c = twice(b);
  function twice(n: number): number {
    return n * 2;
  }
  return a + "," + b + "," + c;
}
console.log(run());
