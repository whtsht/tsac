// error: Cannot create an instance of an abstract class.
abstract class A {
  abstract m(): number;
}
console.log(new A());
