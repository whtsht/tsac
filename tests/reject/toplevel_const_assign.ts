// error: Cannot assign to 'x' because it is a constant.
// tsc: reject
const x = 1;
function f(): void {
  x = 2;
}
f();
