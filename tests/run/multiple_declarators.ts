// Several variables in one declaration are declared in order: a later initializer reads an earlier variable.
let a = 1, b = a + 1;
const c = "x", d: number = b * 10;
console.log(a, b, c, d);
a = 5;
b += a;
console.log(a, b);

function sum(xs: number[]): number {
  let total = 0, count = 0;
  for (let i = 0, len = xs.length; i < len; i++) {
    total += xs[i] ?? 0;
    count++;
  }
  return total * 100 + count;
}
console.log(sum([1, 2, 3]));

// Each variable of a 'for' head is copied for each iteration.
const fs: (() => string)[] = [];
for (let i = 0, j = 10; i < 3; i++) {
  const k = i;
  fs.push(() => k + ":" + j);
}
for (const f of fs) console.log(f());

let p: number | undefined, q = "q";
p = 3;
console.log(p, q);

export const e1 = 7, e2 = e1 * 2;
console.log(e1, e2);
