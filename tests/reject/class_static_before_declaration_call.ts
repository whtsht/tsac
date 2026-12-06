// error: 'f' can read 'A' before its declaration has run
function f(): number {
  return A.m();
}
console.log(f());
class A {
  static m(): number {
    return 1;
  }
}
