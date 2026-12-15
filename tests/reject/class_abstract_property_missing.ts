// error: Non-abstract class 'B' does not implement inherited abstract member 'x' from class 'A'.
abstract class A {
  abstract x: number;
}
class B extends A {}
console.log(1);
