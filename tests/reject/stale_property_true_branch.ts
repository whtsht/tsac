// error: 'failed' has type 'never' here; tsac does not support using such a value
// tsc: accept
// The test of st.failed is accepted, but in its true branch tsc's type of st.failed is never while
// its value is true
interface State {
  failed: boolean;
}
function fail(st: State): void {
  st.failed = true;
}
function f(st: State): string {
  if (st.failed) return "a";
  fail(st);
  if (st.failed) {
    const s: string = st.failed;
    return s;
  }
  return "c";
}
console.log(f({ failed: false }));
