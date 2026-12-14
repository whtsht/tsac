// error: Property 'b' is used before being assigned.
class A {
  a: number = this.b + 1;
  b: number = 1;
}
console.log(new A().a);
