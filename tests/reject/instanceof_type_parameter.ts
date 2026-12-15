// error: narrowing a value of a type parameter by instanceof is not supported yet
class A {}
function f<T>(x: T): boolean {
  return x instanceof A;
}
console.log(f(new A()));
