class A {
  hello(): string {
    return "A";
  }
}
class B {
  hello(): string {
    return "B";
  }
}
function pick(b: boolean): unknown {
  if (b) return new A();
  return new B();
}
console.log((pick(true) as A).hello());
const a: A = pick(false) as A;
