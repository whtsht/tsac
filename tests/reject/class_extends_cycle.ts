// error: recursively references itself as a base type.
class A extends B {}
class B extends A {}
console.log(typeof new A());
