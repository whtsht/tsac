// error: generic base classes are not supported yet
class A {}
class B extends A<number> {}
console.log(typeof new B());
