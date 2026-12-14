class A {
  hello(): string {
    return "A";
  }
}
const u: unknown = ["a"];
const s: A | string[] = u as A | string[];
console.log(s === null);
const n = u as A | number[];
