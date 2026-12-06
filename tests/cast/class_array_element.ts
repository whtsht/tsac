// The element type of an array is checked also when the target type includes a class
class A {
  hello(): string {
    return "A";
  }
}
const u: unknown = ["a"];
const s: A | string[] = u as A | string[];
console.log(s === null);
const n = u as A | number[];
