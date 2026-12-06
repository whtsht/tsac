// error: property 'z' must be declared with 'declare' and accept undefined, because the constructor of base class 'A' lets 'this' escape
function keep(a: A): void {
  console.log(typeof a);
}
class A {
  constructor() {
    keep(this);
  }
}
class B extends A {}
class C extends B {
  declare z: number;
  constructor() {
    super();
    this.z = 1;
  }
}
console.log(new C().z);
