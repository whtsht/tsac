// error: Type 'true' is not assignable to type 'string'.
// tsc: accept
// fail(st) sets st.failed to true. tsc keeps st.failed: false after the call, so in the true branch
// of the test it gives st.failed the type never; tsac gives it the type true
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
