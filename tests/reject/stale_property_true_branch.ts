// error: Type 'true' is not assignable to type 'string'.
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
