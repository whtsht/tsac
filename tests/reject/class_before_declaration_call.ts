// error: 'make' can read 'A' before its declaration has run
function make(): A {
  return new A();
}
const a = make();
class A {}
console.log(typeof a);
