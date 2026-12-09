// error: 'A.f' can read 'A.b' before its declaration has run (JavaScript reads undefined); tsac requires the declaration to run before the call
class A {
  static a = A.f();
  static f(): number {
    return A.b;
  }
  static b = 1;
}
console.log(A.a);
