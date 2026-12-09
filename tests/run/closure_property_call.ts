// Calls of function values stored in properties of class instances and of objects

type Op = (a: number, b: number) => number;

class Calc {
  declare op: Op;
  declare name: string;
  constructor(name: string, op: Op) {
    this.name = name;
    this.op = op;
  }
  run(a: number, b: number): number {
    return this.op(a, b);
  }
}

interface Handler {
  label: string;
  handle: (s: string) => string;
  maybe: ((n: number) => number) | null;
}

const add = new Calc("add", (a, b) => a + b);
let factor = 3;
const mul = new Calc("mul", (a, b) => a * b * factor);
console.log("calc", add.run(2, 3), mul.op(2, 5));
factor = 10;
console.log("calc", mul.run(1, 1));

const h: Handler = { label: "h", handle: (s) => s + "!", maybe: null };
console.log("handler", h.handle("hi"));
if (h.maybe !== null) console.log("never");
const h2: Handler = { label: "h2", handle: (s) => s, maybe: (n) => n + 1 };
const m = h2.maybe;
if (m !== null) console.log("maybe", m(1));
