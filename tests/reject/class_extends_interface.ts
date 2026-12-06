// error: Cannot extend an interface 'I'. Did you mean 'implements'?
interface I {
  x: number;
}
class A extends I {}
console.log(typeof new A());
