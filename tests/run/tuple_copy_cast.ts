// A copy of a tuple is an array, so a cast from unknown accepts it. Writes to the copy leave the tuple as it was.
const t: [number, string] = [1, "a"];
function back(u: unknown): (number | string)[] {
  return u as (number | string)[];
}
const copies: (number | string)[][] = [t.slice(), t.slice(1), t.concat([2]), [...t], [0, ...t], [...t, 0]];
const [, ...rest] = t;
copies.push(rest);
const arr: (number | string)[] = ["q"];
copies.push(arr.concat(t));
for (const c of copies) {
  const a = back(c);
  a.fill("z");
  console.log(a.length, a[0], a[a.length - 1]);
}
console.log(t[0] * 2, t[1]);
const h: [number, number] = [3, 4];
const hu: unknown = h;
console.log((hu as number[]).length);
const ps: [number, string][] = [[5, "b"]];
const pu: unknown = ps;
const back2 = pu as [number, string][];
const p = back2[0];
if (p !== undefined) console.log(p[0] * 2, p[1]);
