console.log("counter/impl.ts");

export class Counter {
  n: number;
  constructor() {
    this.n = 0;
  }
  add(k: number): void {
    this.n += k;
  }
}

export function count(c: Counter): number {
  return c.n;
}
