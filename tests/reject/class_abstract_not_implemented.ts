// error: Non-abstract class 'B' does not implement inherited abstract member 'm' from class 'A'.
abstract class A {
  abstract m(): number;
}
class B extends A {}
console.log(1);
