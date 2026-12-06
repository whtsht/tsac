// error: Class 'B' defines instance member property 'm', but extended class 'A' defines it as instance member function.
class A {
  m(): number {
    return 1;
  }
}
class B extends A {
  declare m: number;
}
console.log(typeof new B());
