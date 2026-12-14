function sum(a: number[]): number {
  let s = 0;
  for (const x of a) s += x;
  return s;
}
function range(n: number): number[] {
  const out: number[] = [];
  let i = 0;
  while (i < n) {
    out.push(i);
    i += 1;
  }
  return out;
}
function empty(): string[] {
  return [];
}

const a = [1, 2.5, -0, 1e21];
console.log(a.length, sum(a));
console.log(a.push(4), a.length, sum(a));
console.log(sum([]), sum([3, 4]), sum(range(5)), range(0).length, empty().length);

const b = a;
b.push(100);
console.log(a.length, b.length);

const flags = [true, false, true];
for (const f of flags) console.log(f);
const words: string[] = [];
words.push("x");
words.push("y" + 1);
words.push("");
for (const w of words) console.log("word", w.length);
const grid: number[][] = [[1, 2], [], [3]];
grid.push([]);
grid.push(range(3));
for (const row of grid) console.log(row.length, sum(row));
const deep: string[][][] = [[["a"]], [[], ["b", "c"]]];
for (const level of deep) {
  for (const inner of level) console.log(inner.length);
}

const growing = [1];
for (const x of growing) {
  if (x < 5) growing.push(x + 1);
  console.log("visit", x);
}
let current = [1, 2, 3];
for (const x of current) {
  current = [10];
  console.log("old", x, current.length);
}
for (let x of [1, 2, 3, 4, 5]) {
  if (x === 2) continue;
  x = x * 10;
  if (x > 40) break;
  console.log("x", x);
}
for (const x of range(0)) console.log("never", x);

let c = [1];
if (c.length === 0) {
  c = [2];
  if (c.length === 1) console.log("one");
}
const q: number[] = [];
while (q.length < 3) q.push(q.length * 2);
console.log(sum(q), q.length === 3);
