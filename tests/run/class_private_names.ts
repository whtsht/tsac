class Counter {
  #count: number = 0;
  count: string = "public";
  #step: number;
  #log?: string;

  constructor(step: number) {
    this.#step = step;
  }

  #advance(): number {
    this.#count += this.#step;
    return this.#count;
  }

  tick(): number {
    this.#log = (this.#log ?? "") + "t";
    return this.#advance();
  }

  log(): string {
    return this.#log ?? "";
  }

  same(other: Counter): boolean {
    return this.#count === other.#count;
  }
}

class Sub extends Counter {
  #extra: number = 1;
  bump(): number {
    this.#extra += 1;
    return this.tick() + this.#extra;
  }
}

const c = new Counter(2);
c.tick();
console.log(c.tick(), c.count, c.log(), c.same(new Counter(1)), c.same(c));
const s = new Sub(3);
console.log(s.bump(), s.bump());
