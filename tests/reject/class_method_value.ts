// error: methods cannot be used as values
class A {
  m(): number {
    return 1;
  }
}
const f = new A().m;
console.log(typeof f);
