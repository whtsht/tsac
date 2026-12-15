// error: The right-hand side of an 'instanceof' expression must be a class.
function f(): number {
  return 1;
}
class A {}
console.log(new A() instanceof f);
