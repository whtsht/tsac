// error: 'f' can read 'x' before its declaration has run
// The declaration of x has not run while its initializer is evaluated
const x: number = f();
function f(): number {
  return x + 1;
}
console.log(x);
