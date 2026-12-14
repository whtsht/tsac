// error: 'f' can read 'x' before its declaration has run
const x: number = f();
function f(): number {
  return x + 1;
}
console.log(x);
