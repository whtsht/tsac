console.log("lib.ts");

function twice(n: number): number {
  return n * 2;
}

class Pair {
  a: number;
  b: number;
  constructor(a: number, b: number) {
    this.a = a;
    this.b = b;
  }
}

interface Named {
  name: string;
}

const label = "lib";

export { label, Named, Pair, twice as double };
