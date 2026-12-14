class Query {
  declare keys: string[];
  declare values: string[];
  constructor() {
    this.keys = ["a", "b"];
    this.values = ["1", "2"];
  }

  get(key: string): string | undefined;
  get(): string[];
  get(key?: string): string | undefined | string[] {
    if (key === undefined) return this.values;
    for (let i = 0; i < this.keys.length; i++) {
      if (this.keys[i] === key) return this.values[i];
    }
    return undefined;
  }

  describe(n: number): string;
  describe(s: string): string;
  describe(flag: boolean): string;
  describe(x: number | string | boolean): string {
    return typeof x + ":" + x;
  }

  count(...xs: number[]): number;
  count(...xs: number[]): number {
    return xs.length;
  }

  log(message: string): void;
  log(message: string, level: number): void;
  log(message: string, level?: number): void {
    console.log("log", level ?? 0, message);
  }
}

const q = new Query();
const one: string | undefined = q.get("b");
const all: string[] = q.get();
console.log("get", one, q.get("z"), all.length, all.join(","));
console.log("describe", q.describe(1), q.describe("s"), q.describe(true));
console.log("count", q.count(), q.count(1, 2, 3));
q.log("hi");
q.log("hey", 2);

class Base {
  pick(i: number): number;
  pick(s: string): number;
  pick(x: number | string): number {
    return typeof x === "number" ? x : x.length;
  }
}
class Derived extends Base {
  override pick(x: number | string): number {
    return typeof x === "number" ? x * 10 : -1;
  }
}
const items: Base[] = [new Base(), new Derived()];
for (const b of items) console.log("override", b.pick(2), b.pick("abc"));

class Holder<T> {
  declare items: T[];
  constructor(items: T[]) {
    this.items = items;
  }
  at(i: number): T | undefined;
  at(): T[];
  at(i?: number): T | undefined | T[] {
    return i === undefined ? this.items : this.items[i];
  }
}
const h = new Holder([5, 6]);
const firstItem: number | undefined = h.at(0);
console.log("generic", firstItem, h.at().length);
