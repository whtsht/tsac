// error: Block-scoped variable 'x' used before its declaration.
// tsc: reject
// In JavaScript the inner x is in its temporal dead zone, so this would throw a ReferenceError.
let x = 1;
{
  console.log(x);
  let x = 2;
  console.log(x);
}
