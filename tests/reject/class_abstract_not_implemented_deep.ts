// error: Non-abstract class 'C' does not implement inherited abstract member 'm' from class 'A'.
abstract class A {
  abstract m(): number;
}
abstract class B extends A {}
class C extends B {}
console.log(1);
