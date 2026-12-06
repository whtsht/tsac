class A {
  hello(): string {
    return "A";
  }
}
function pick(b: boolean): A | null {
  if (b) return new A();
  return null;
}
console.log((pick(true) as A).hello());
const a: A = pick(false) as A;
