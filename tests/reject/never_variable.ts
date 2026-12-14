// error: 's' has type 'never' here
function f(s: string): void {
  if (s === undefined) {
    const n: number = s;
    console.log(n);
  }
}
f("a");
