// error: 'f' can read 'x' before its declaration has run
function f(): number {
  return x;
}
console.log(f());
const x = 1;
