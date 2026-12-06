// Arrow functions: parameter and return types from the expected function type, inferred return types,
// function values passed, returned and stored, captured variables, and nested arrow functions

function apply(f: (x: number) => number, v: number): number {
  return f(v);
}

function twice(f: (s: string) => string): (s: string) => string {
  return (s) => f(f(s));
}

function makeAdder(n: number): (x: number) => number {
  const m = n * 2;
  return (x) => x + n + m;
}

// k is captured through two arrow functions
function curry(k: number): (a: number) => (b: number) => number {
  return (a) => (b) => a * 100 + b * 10 + k;
}

// The narrowing of k where the function is created applies in its body
function describe(k: string | undefined): string {
  if (k === undefined) return "none";
  const f = () => k.length;
  return "length " + f();
}

class Counter {
  declare n: number;
  declare step: number;
  constructor(step: number) {
    this.n = 0;
    this.step = step;
  }
  // `this` is captured
  incrementer(): () => number {
    return () => {
      this.n += this.step;
      return this.n;
    };
  }
}

const base = 10;
let unchanged = 5;
const addBase = (x: number) => x + base + unchanged;
console.log(apply(addBase, 1));
console.log(apply((x) => x * 2, 7));
console.log(twice((s) => s + "!")("hi"));

const add3 = makeAdder(3);
console.log(add3(1), makeAdder(10)(1));
console.log(curry(7)(1)(2));
console.log("r", describe("abc"), describe(undefined));

const c = new Counter(4);
const inc = c.incrementer();
inc();
console.log(inc(), c.n);

// Each iteration has its own x, which the function value keeps
const fs: (() => number)[] = [];
for (const x of [1, 2, 3]) fs.push(() => x * x);
let sum = 0;
for (const f of fs) sum += f();
console.log(sum);

// Literal types are widened in an inferred return type
const one = () => 1;
let n = one();
n += 1;
console.log(n);

// A function type in a union
let maybe: ((x: number) => number) | undefined = undefined;
if (sum > 0) maybe = add3;
if (maybe !== undefined) console.log(maybe(0));
console.log(typeof addBase, typeof maybe, maybe === add3, maybe === addBase);

const pick = (b: boolean): string => {
  if (b) return "yes";
  return "no";
};
console.log("pick", pick(true), pick(false));
console.log("u", unchanged);
