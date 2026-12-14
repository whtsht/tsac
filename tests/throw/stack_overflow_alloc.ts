function f(s: string, n: number): number {
  return f("level " + n, n + 1) + s.length;
}
console.log("start");
console.log(f("", 0));
