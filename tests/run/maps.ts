// Maps with string and number keys: insertion order, SameValueZero keys, changes during iteration,
// copies, and maps stored in objects and arrays.

interface Scope {
  names: Map<string, Entry>;
  depth: number;
}

type Entry = { k: "var"; id: number } | { k: "func"; params: string[] };

function newScope(depth: number): Scope {
  return { names: new Map(), depth: depth };
}

function describe(e: Entry | undefined): string {
  if (e === undefined) return "missing";
  if (e.k === "var") return "var " + e.id;
  return "func(" + e.params.join(", ") + ")";
}

function counts(words: string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const w of words) out.set(w, (out.get(w) ?? 0) + 1);
  return out;
}

function sameEntries(a: Map<string, number>, b: Map<string, number>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) {
    const o = b.get(k);
    if (o === undefined || o !== v) return false;
  }
  return true;
}

function show(m: Map<number, string>): string {
  let out = "";
  for (const [k, v] of m) out += "(" + k + " " + v + ")";
  return out;
}

const s = newScope(0);
s.names.set("x", { k: "var", id: 1 }).set("f", { k: "func", params: ["a", "b"] });
console.log("|", describe(s.names.get("x")), describe(s.names.get("f")), describe(s.names.get("y")));
console.log("|", s.names.has("f"), s.names.has("g"), s.names.size, s.depth);

const c = counts(["a", "b", "a", "c", "b", "a"]);
for (const [w, n] of c) console.log("|", w, n);
console.log("|", sameEntries(c, counts(["c", "b", "b", "a", "a", "a"])), sameEntries(c, counts(["a"])));

// Updating a key keeps its position; deleting and setting it again moves it to the end
const order = new Map<string, number>();
order.set("one", 1).set("two", 2).set("three", 3);
order.set("one", 11);
order.delete("two");
order.set("two", 22);
let keys = "";
for (const k of order.keys()) keys += k + " ";
console.log(keys);
let total = 0;
for (const v of order.values()) total += v;
console.log(total);

// +0 and -0 are one key, stored as +0; all NaNs are one key
const nums = new Map<number, string>();
nums.set(-0, "zero");
nums.set(0 / 0, "nan");
console.log("|", nums.get(0), nums.get(-0), nums.get(Math.sqrt(-1)), nums.size);
for (const k of nums.keys()) console.log(k);
console.log("|", nums.delete(0), nums.delete(0), nums.size);

// Entries deleted before they are reached are not visited; entries added during the iteration are
const live = new Map<number, string>();
for (let i = 0; i < 10; i++) live.set(i, "v" + i);
let visited = "";
for (const [k, v] of live) {
  visited += v + " ";
  if (k === 1) {
    for (let j = 2; j < 9; j++) live.delete(j);
  }
  if (k === 9) {
    for (let j = 100; j < 140; j++) live.set(j, "w" + j);
  }
}
console.log(visited);
console.log(live.size);

// Deleting every key while iterating over the keys
const all = new Map<string, boolean>();
for (let i = 0; i < 50; i++) all.set("k" + i, i % 2 === 0);
for (const k of all.keys()) {
  if (k !== "k7") all.delete(k);
}
console.log("|", all.size, all.get("k7"), all.has("k8"));

// A copy is independent of the original
const orig = new Map<number, string>();
orig.set(3, "c").set(1, "a").set(2, "b");
orig.delete(1);
const copy = new Map(orig);
copy.set(4, "d");
orig.set(5, "e");
console.log(show(orig));
console.log(show(copy));

// Maps of arrays and of maps
const groups = new Map<string, number[]>();
for (let i = 0; i < 10; i++) {
  const key = i % 3 === 0 ? "three" : "other";
  const g = groups.get(key);
  if (g === undefined) groups.set(key, [i]);
  else g.push(i);
}
for (const [k, g] of groups) {
  let line = k;
  for (const x of g) line += " " + x;
  console.log(line);
}
const nested = new Map<string, Map<number, string>>();
nested.set("a", new Map());
const inner = nested.get("a");
if (inner !== undefined) inner.set(1, "x").set(2, "y");
const again = nested.get("a");
console.log(again === undefined ? "none" : show(again));

// Values of a union type and a list of maps
const optional = new Map<string, number | undefined>();
optional.set("u", undefined);
optional.set("n", 5);
console.log("|", optional.get("u"), optional.get("n"), optional.has("u"), optional.get("z"));
const list: Map<string, number>[] = [new Map(), counts(["q"])];
for (const m of list) console.log(m.size);

// size is narrowed like length; a call to set discards only the sound narrowing
const sized = new Map<string, number>();
if (sized.size === 0) {
  console.log(sized.size);
  sized.set("a", 1);
}
console.log(sized.size);
