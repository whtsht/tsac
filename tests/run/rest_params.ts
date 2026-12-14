function sum(...xs: number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return s;
}
console.log("sum", sum(), sum(1), sum(1, 2, 3));

function tag(name: string, ...parts: string[]): string {
  return name + ":" + parts.length + ":" + parts.join("/");
}
console.log("tag", tag("a"), tag("b", "x"), tag("c", "x", "y"));

function maybe(a: number, b?: number, ...more: number[]): string {
  return a + " " + (b === undefined ? "-" : "" + b) + " " + more.length;
}
console.log("maybe", maybe(1), maybe(1, 2), maybe(1, 2, 3, 4));

function first<T>(fallback: T, ...items: T[]): T {
  const x = items[0];
  return x === undefined ? fallback : x;
}
console.log("generic", first(0), first(0, 5, 6), first("z", "a"));

class Log {
  declare lines: string[];
  constructor(...initial: string[]) {
    this.lines = initial;
  }
  add(...more: string[]): number {
    for (const m of more) this.lines.push(m);
    return this.lines.length;
  }
}
const log = new Log("a", "b");
console.log("class", log.add(), log.add("c", "d"), log.lines.join(","), new Log().lines.length);

const join = (sep: string, ...words: string[]): string => words.join(sep);
console.log("arrow", join("-"), join("-", "p", "q"));

type Handler = (label: string, ...values: number[]) => string;
const show: Handler = (label, ...values) => label + "=" + values.length;
const handlers: Handler[] = [show, (l) => l];
for (const h of handlers) console.log("type", h("n"), h("n", 1, 2));

function pass(f: (...args: number[]) => number): number {
  return f(1, 2, 3) + f();
}
const count = (...args: number[]): number => args.length;
console.log("value", pass(count), pass((...a) => sum(a.length, 10)));
