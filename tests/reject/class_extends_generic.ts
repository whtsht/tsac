// error: Type 'A' is not generic.
class A {}
class B extends A<number> {}
console.log(typeof new B());
