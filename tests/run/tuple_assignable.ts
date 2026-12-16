type Entry = [string, number];
type Res = [Entry[], string[]] | [Entry[]];
function mk(n: number): Res {
  if (n > 0) return [[["a", n]], ["p"]];
  return [[]];
}
const r = mk(1);
const list = r[0];
console.log(list.length);
const e0 = list[0];
if (e0 !== undefined) console.log(e0[0].length, e0[1]);
const st = r[1];
console.log(st?.length === undefined);
const entries: Entry[] = [];
entries.push(["k", 3]);
entries.forEach(([a, b]) => console.log(a.length, b));
const u: unknown = entries;
const back = u as Entry[];
console.log(back.length);
const x = ["a", 2] as Entry;
console.log(x[1]);
const arr: (string | number)[] = x;
console.log(arr.length);
const s2: [string, string] = ["a", "b"];
const joined: string[] = s2;
joined.push("c");
console.log(joined.length, s2.length);
