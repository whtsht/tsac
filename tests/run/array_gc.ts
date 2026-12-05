// Arrays of strings and of arrays keep their elements alive across garbage collections.
function label(i: number): string {
  return "item" + i;
}
const strs: string[] = [];
const rows: number[][] = [];
let i = 0;
while (i < 20000) {
  strs.push(label(i));
  rows.push([i, i + 1]);
  i += 1;
}
// Allocate garbage so that the collector runs several times
let junk = "";
let j = 0;
while (j < 200000) {
  junk = "x" + j;
  j += 1;
}
let total = 0;
let ok = true;
let k = 0;
for (const s of strs) {
  total += s.length;
  if (s.charCodeAt(0) !== 105 || s.length !== label(k).length) ok = false;
  k += 1;
}
let rowSum = 0;
for (const r of rows) {
  for (const v of r) rowSum += v;
}
console.log(total, ok, rowSum, junk.length);
