// error: reading a property narrowed to 'false' is not supported here
// tsc: accept
// !st.failed is stored, so its value is used beyond selecting a branch: tsc's type of it is true,
// but fail(st) has set st.failed to true
interface State {
  failed: boolean;
}
function fail(st: State): void {
  st.failed = true;
}
const st: State = { failed: false };
if (!st.failed) {
  fail(st);
  const ok = !st.failed;
  console.log(ok);
}
