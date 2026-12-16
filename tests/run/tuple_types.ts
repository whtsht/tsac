type Pair = [string, number];
const p: Pair = ["a", 1];
const [k, v] = p;
console.log(k.length, v + 1);
const pairs: Pair[] = [["x", 1], ["y", 2]];
for (const [name, n] of pairs) console.log(name.length, n);
for (const q of pairs) console.log(q[0].length, q[1]);
function swap(x: [number, string]): [string, number] {
  return [x[1], x[0]];
}
const sw = swap([5, "s"]);
console.log(sw[0].length, sw[1]);
const m: [[number, string][], string[]] = [[[1, "a"]], ["z"]];
const first = m[0][0];
if (first !== undefined) console.log(first[1].length, first[0]);
const [list, rest] = m;
console.log(list.length, rest.length);
const un: [number, undefined | string] = [1, undefined];
console.log(un[0], un[1] === undefined);
function g(f: [() => number, number]): number {
  return f[0]() + f[1];
}
console.log(g([() => 1, 2]));
const [, second] = p;
console.log(second);
function wrap<T>(x: T): [T, T] {
  return [x, x];
}
const w = wrap(3);
console.log(w[0] + w[1]);
class Box {
  items: [string, number][] = [];
  pair: [number, number] = [0, 0];
}
const b = new Box();
b.items.push(["z", 9]);
b.pair = [4, 5];
const o: { p: [number, string] } = { p: [1, "q"] };
console.log(b.items.length, b.pair[1], o.p[1].length);
function opt(p?: [number, number]): number {
  return p === undefined ? 0 : p[0] + p[1];
}
console.log(opt(), opt([1, 2]));
let tt: [number, string] | undefined = undefined;
tt = [1, "a"];
console.log(tt[0]);
const nested: [[number, number], string] = [[1, 2], "s"];
console.log(nested[0][1], nested[1].length);
const fnTuple = (x: number): [number, boolean] => [x, x > 1];
const [fa, fb] = fnTuple(2);
console.log(fa, fb);
function len(t: [number, string, boolean]): number {
  return t.length;
}
console.log(len([1, "a", true]));
