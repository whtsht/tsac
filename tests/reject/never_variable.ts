// error: 's' has type 'never' here
// tsc: accept
// tsc accepts any use of never; tsac rejects it because the C representation would not fit
function f(s: string): void {
  if (s === undefined) {
    const n: number = s;
    console.log(n);
  }
}
f("a");
