// error: Cannot assign to 'x' because it is a constant.
const x = 1;
function f(): void {
  x = 2;
}
f();
