// error: Type 'A' is not assignable to type 'B'.
class A {}
class B extends A {}
const b: B = new A();
console.log(typeof b);
