// error: 'static' modifier must precede 'override' modifier.
// deno-fmt-ignore-file
class A {
  static m(): number {
    return 1;
  }
}
class B extends A {
  override static m(): number {
    return 2;
  }
}
console.log(B.m());
