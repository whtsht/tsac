// error: Class 'A' used before its declaration.
class B extends A {}
class A {}
console.log(typeof new B());
