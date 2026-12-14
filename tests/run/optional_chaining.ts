// An optional chain is undefined when its object is null or undefined; otherwise the rest of the chain runs.
class Counter {
  declare count: number;
  declare next: Counter | undefined;
  constructor(count: number, next: Counter | undefined) {
    this.count = count;
    this.next = next;
  }
  bump(): number {
    stats.calls += 1;
    this.count += 1;
    return this.count;
  }
  self(): Counter {
    return this;
  }
}

const stats = { calls: 0, evaluated: 0 };

function make(c: Counter | undefined): Counter | undefined {
  stats.evaluated += 1;
  return c;
}

function maybe(c: Counter | undefined): Counter | undefined {
  return c;
}

function orNull(c: Counter | null): Counter | null {
  return c;
}

const two = new Counter(1, new Counter(2, undefined));
const none = maybe(undefined);
const nothing = orNull(null);

console.log(two?.count, none?.count, nothing?.count);
console.log(two.next?.count, two.next?.next?.count);

// The whole rest of the chain is skipped, including calls and their arguments.
console.log(none?.self().count, none?.bump(), none?.self().bump());
console.log(two?.self().self().count);
console.log(two.next?.bump(), stats.calls);
console.log(none?.next?.bump(), stats.calls);

// The object is evaluated once.
console.log(make(two)?.next?.count, stats.evaluated);
console.log(make(none)?.count, stats.evaluated);

// Element access, strings and arrays.
function strings(xs: string[] | undefined): string[] | undefined {
  return xs;
}
const words = strings(["ab", "cd"]);
const missing = strings(undefined);
console.log(words?.length, words?.[1], missing?.[0], missing?.length);
function text(x: string | null | undefined): string | null | undefined {
  return x;
}
const s = text("hello");
console.log(s?.length, s?.charAt(1), s?.slice(1).charAt(0));
const t = text(undefined);
console.log(t?.slice(1).length);

// A void call in a statement.
none?.bump();
two?.bump();
console.log(two.count, stats.calls);

// '??' gives a default.
console.log(none?.count ?? -1, two?.count ?? -1);

// A chain that is not undefined, by truthiness or by comparison, narrows its object.
function first(xs: string[] | undefined): string {
  if (xs?.length) return xs[0] ?? "";
  return "none";
}
console.log("first", first(["x"]), first([]), first(undefined));

function strip(sub: string | undefined): string {
  return sub?.charAt(0) === "/" ? sub.slice(1) : "" + sub;
}
console.log("strip", strip("/a"), strip("b"), strip(undefined));

function size(c: Counter | undefined): number {
  if (c?.next !== undefined) return c.count;
  return -1;
}
console.log(size(two), size(two.next), size(undefined));

function flag(m: Map<string, number> | undefined, key: string): boolean {
  return m?.has(key) && m.size > 0 ? true : false;
}
const m = new Map<string, number>();
m.set("k", 1);
console.log(flag(m, "k"), flag(m, "j"), flag(undefined, "k"));

// A chain in an arrow function.
const nextCount = (c: Counter | undefined): number | undefined => c?.next?.count;
console.log(nextCount(two), nextCount(two.next), nextCount(undefined));
