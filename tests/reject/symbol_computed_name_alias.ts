// error: A computed property name must be a constant declared at the top level as Symbol()
const A = Symbol("a");
const B = A;
class C {
  [A] = 1;
  [B] = 2;
}
const c = new C();
c[A] = 5;
console.log(c[A] + c[B]);
