// error: Type '"one"' is not assignable to type 'number'.
class A {
  a: number = "one";
}
console.log(new A().a);
