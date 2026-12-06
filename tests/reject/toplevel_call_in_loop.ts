// error: 'f' can read 'x' before its declaration has run
function f(): number {
  return x;
}
let i = 0;
while (i < 1) {
  console.log(f());
  i += 1;
}
const x = 1;
