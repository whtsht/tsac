// error: property 'a' needs a type annotation (zelk infers the type only from a literal or an arrow function
const one = 1;
class A {
  a = one;
}
console.log(new A().a);
