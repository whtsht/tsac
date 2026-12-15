// error: This member must have an 'override' modifier because it overrides a member in the base class 'A'.
abstract class A {
  abstract m(): number;
}
abstract class B extends A {
  abstract m(): number;
}
console.log(1);
