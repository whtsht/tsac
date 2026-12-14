const state = { evaluated: 0 };
function next(): number {
  state.evaluated += 1;
  return state.evaluated * 100;
}

function add(a: number, b: number = 10): number {
  return a + b;
}
console.log("add", add(1), add(1, 2), add(1, undefined));

function lazy(a: number, b: number = next()): number {
  return a + b;
}
console.log("lazy", lazy(1, 2), state.evaluated);
console.log("lazy", lazy(1), state.evaluated);
console.log("lazy", lazy(1), state.evaluated);

function earlier(a: number, b: number = a * 2, c: string = "<" + b + ">"): string {
  return a + " " + b + " " + c;
}
console.log("earlier", earlier(1), earlier(1, 5), earlier(1, 5, "c"));

function keepsNull(x: number | null = 7): string {
  return x === null ? "null" : "" + x;
}
console.log("null", keepsNull(), keepsNull(null), keepsNull(3));

function middle(a: string = "a", b: string): string {
  return a + b;
}
console.log("middle", middle(undefined, "b"), middle("x", "y"));

function afterOptional(a?: number, b: string = "b"): string {
  return (a ?? 0) + b;
}
console.log("after optional", afterOptional(), afterOptional(1), afterOptional(1, "c"));

function captured(n: number = 3): () => number {
  return () => n * 2;
}
console.log("captured", captured()(), captured(5)());

function reassigned(s: string = "s"): string {
  s = s + "!";
  return s;
}
console.log("reassigned", reassigned(), reassigned("t"));

class Counter {
  declare count: number;
  declare step: number;
  constructor(start: number = 0, step: number = 1) {
    this.count = start;
    this.step = step;
  }
  advance(times: number = 1): number {
    this.count += this.step * times;
    return this.count;
  }
  static make(start: number = 50): Counter {
    return new Counter(start);
  }
}
const c = new Counter();
console.log("class", c.advance(), c.advance(3), new Counter(10, 5).advance(), Counter.make().count);

class Box<T> {
  declare value: T;
  constructor(value: T) {
    this.value = value;
  }
  or(fallback: T = this.value): T {
    return fallback;
  }
}
console.log("generic", new Box(4).or(), new Box("v").or("w"));

function pick<T>(items: T[], index: number = 0): T {
  return items[index] as T;
}
console.log("pick", pick([1, 2, 3]), pick(["a", "b"], 1));

const scale = (x: number, factor: number = 2): number => x * factor;
console.log("arrow", scale(3), scale(3, 3));

type Joiner = (parts: string[], sep?: string) => string;
const join: Joiner = (parts, sep = ",") => {
  let out = "";
  for (let i = 0; i < parts.length; i++) out = i === 0 ? parts[i] as string : out + sep + parts[i];
  return out;
};
console.log("context", join(["a", "b"]), join(["a", "b"], "-"));
