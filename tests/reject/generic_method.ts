// error: calls of generic functions are not supported yet
class A {
  id<T>(x: T): T {
    return x;
  }
}
console.log(new A().id(1));
