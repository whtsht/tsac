class Base {
  parts: string[];
  constructor(head: string, ...rest: string[]) {
    this.parts = [head].concat(rest);
  }
}
class Derived extends Base {
  tag: string = "d";
}
const d = new Derived("a", "b", "c");
console.log("r", d.tag, d.parts.length, d.parts.join("|"));
