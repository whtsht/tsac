// error: Class 'A' used before its declaration.
const a = new A();
class A {}
console.log(typeof a);
