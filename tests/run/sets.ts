class Registry {
  seen: Set<string> = new Set();
  codes: Set<number> = new Set<number>();
  note(name: string): boolean {
    if (this.seen.has(name)) return false;
    this.seen.add(name);
    return true;
  }
}

const names = new Set<string>();
names.add("b").add("a").add("b");
console.log(names.size, names.has("a"), names.has("c"));
console.log(names.delete("a"), names.delete("a"), names.size);
names.add("a");
let order = "";
for (const n of names) order += n + " ";
console.log(order);

const nan = 0 / 0;
const codes: Set<number> = new Set();
codes.add(0);
codes.add(-0);
codes.add(nan);
codes.add(nan);
codes.add(1);
console.log(codes.size, codes.has(0), codes.has(nan), codes.has(2));

const fromArray = new Set(["x", "y", "x", "z"]);
const fromNumbers = new Set([301, 302, 301]);
console.log(fromArray.size, fromNumbers.size, fromNumbers.has(302));
const copy = new Set(fromArray);
copy.add("w");
console.log(fromArray.size, copy.size);
const chars = new Set(".\\+*[^]$()");
console.log(chars.size, chars.has("\\"), chars.has("a"));
console.log(new Set("aab").size, new Set("\u{1F600}\u{1F600}x").size);

console.log("|", [...names].join(","), [...fromNumbers, 9].length);
const sorted = [...copy].concat(["v"]);
console.log(sorted.length);

const reg = new Registry();
console.log(reg.note("a"), reg.note("a"), reg.seen.size, reg.codes.size);

const methods = new Map<string, Set<string>>();
const set = methods.get("/") ?? new Set<string>();
set.add("GET");
methods.set("/", set);
for (const [path, ms] of methods) console.log("|", path, ms.size);

let grown = 0;
const big = new Set<number>();
for (let i = 0; i < 1000; i++) big.add(i % 300);
for (const v of big) grown += v;
console.log(big.size, grown);
