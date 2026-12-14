const add = (a: number, b?: number): number => b === undefined ? a : a + b;
console.log("add", add(1), add(1, 2), add(1, undefined));

const label = (name: string, prefix?: string, suffix?: string): string => {
  return (prefix ?? "<") + name + (suffix ?? ">");
};
console.log("label", label("a"), label("b", "["), label("c", "[", "]"));

type Pad = (s: string, width?: number) => string;

function apply(f: Pad, s: string): string {
  return f(s) + "|" + f(s, 4);
}

const pad: Pad = (s, width) => {
  let out = s;
  const w = width ?? 2;
  while (out.length < w) out = out + ".";
  return out;
};
console.log("apply", apply(pad, "x"), apply((s) => s + s, "y"));

interface Fmt {
  show: (n: number, digits?: number) => string;
}
const fmt: Fmt = { show: (n, digits?) => digits === undefined ? "" + n : n + "/" + digits };
console.log("fmt", fmt.show(3), fmt.show(3, 1));

let calls = 0;
const counted: ((x?: number) => number) | null = (x) => {
  calls += 1;
  return x === undefined ? -1 : x;
};
if (counted !== null) console.log("counted", counted(), counted(5), calls);

interface Greeter {
  greet(name?: string): string;
}
const g: Greeter = { greet: (name) => "hello " + (name ?? "you") };
console.log("greeter", g.greet(), g.greet("ann"));
