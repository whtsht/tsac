// error: declaring private name '#m' that base class 'A' also declares is not supported yet
class A {
  #m(): number {
    return 1;
  }
}
class B extends A {
  #m(): number {
    return 2;
  }
}
new B();
