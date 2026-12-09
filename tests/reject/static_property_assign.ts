// error: assigning a static property is not supported yet
class A {
  static x = 1;
}
A.x = 2;
console.log(A.x);
