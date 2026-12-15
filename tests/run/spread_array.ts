// An array literal with a spread element is a new array that holds the elements of the spread arrays in order.
function show(xs: number[]): string {
  let s = "";
  for (const x of xs) s += x + ",";
  return s;
}
const a: number[] = [1, 2];
const b = [...a];
b.push(9);
console.log(a.length, b.length);
const c = [0, ...a, 3, ...b, 4];
console.log(show(c));
function trace(n: number): number {
  console.log("eval", n);
  return n;
}
function many(): number[] {
  console.log("many");
  return [7, 8];
}
console.log(show([trace(1), ...many(), trace(2)]));
const e: (number | undefined)[] = [undefined, 1, ...[2, undefined]];
console.log(e.length);
function sum(...xs: number[]): number {
  let t = 0;
  for (const x of xs) t += x;
  return t;
}
console.log(sum(...a), sum(1, ...a, 5), sum(), sum(...[]));

const nested: number[][] = [[1], ...[[2, 3], [4]], []];
console.log(nested.length, nested[1]?.length);

const names: string[] = ["a", "b"];
const more = ["z", ...names, ...names];
console.log(more.length, more[3]);

const counter = { n: 0 };
function counted(): number[] {
  counter.n += 1;
  return [counter.n];
}
const twice = [...counted(), ...counted()];
console.log(twice.length, twice[0], twice[1]);

function viaDestructuring(): string {
  const [head = 0, ...tail] = [...a, ...b];
  return head + ":" + tail.length;
}
console.log(viaDestructuring());
