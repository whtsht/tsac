// error: Conversion of type 'A' to type 'B' may be a mistake
class A {}
class B {}
console.log(typeof (new A() as B));
