// error: Conversion of type 'B' to type 'C' may be a mistake
class A {}
class B extends A {}
class C extends A {}
const b = new B();
console.log(typeof (b as C));
