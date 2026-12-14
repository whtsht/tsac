// error: Initializers are not allowed in ambient contexts.
class A {
  declare a: number = 1;
}
console.log(new A().a);
