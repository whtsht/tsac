// error: 'g' can read 'x' before its declaration has run
// g reads x through f
function f(): number {
  return x;
}
function g(): number {
  return f() + 1;
}
console.log(g());
const x = 1;
