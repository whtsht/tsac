// error: calls of generic functions are not supported yet
class A {
  static id<T>(x: T): T {
    return x;
  }
}
console.log(A.id(1));
