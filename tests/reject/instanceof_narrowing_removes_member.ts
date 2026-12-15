// error: Property 'x' does not exist on type 'B'.
class A {
  x: number = 1;
}
class B {
  y: number = 2;
}
function f(v: A | B): number {
  if (v instanceof A) return v.x;
  return v.x;
}
console.log(f(new A()));
