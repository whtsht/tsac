// error: 'super' can only be referenced in a derived class.
class A {
  constructor() {
    super();
  }
}
console.log(typeof new A());
