// error: Block-scoped variable 'x' used before its declaration.
let x = 1;
{
  console.log(x);
  let x = 2;
  console.log(x);
}
