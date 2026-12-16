// `Array.isArray(x)` is true for arrays and false for every other value. It narrows x as the type guard
// `arg is any[]` does in lib.es5.d.ts: the true branch keeps the array members, the false branch drops them.
function describe(v: string | string[]): string {
  if (Array.isArray(v)) return "array of " + v.length + " " + v.join("+");
  return "string " + v.length;
}
console.log("describe", describe("a,b"), describe(["a", "b"]), describe([]));

function items(v: string | string[] | null | undefined): string[] {
  if (v === null || v === undefined) return [];
  const parts = Array.isArray(v) ? v : v.split(",");
  const out: string[] = [];
  for (const p of parts) out.push(p);
  return out;
}
console.log(
  "items",
  items("x,y").join("|"),
  items(["p", "q"]).join("|"),
  items(null).length,
  items(undefined).length,
);

function nullable(v: number[] | undefined, w: number[] | null): string {
  return Array.isArray(v) + " " + Array.isArray(w) + " " + !Array.isArray(v);
}
console.log("nullable", nullable([1], [2]), nullable(undefined, null));

function mixed(v: boolean | string[] | number): string {
  if (!Array.isArray(v)) return typeof v === "boolean" ? "bool " + v : "number " + v;
  return "array " + v.length;
}
console.log("mixed", mixed(true), mixed(4), mixed(["a"]));

function both(a: string | string[], b: string | string[]): number {
  if (Array.isArray(a) && !Array.isArray(b)) return a.length + b.length;
  if (!Array.isArray(a) && Array.isArray(b)) return a.length * b.length;
  return -1;
}
console.log("both", both(["a", "b"], "xyz"), both("xyz", ["a", "b"]), both("a", "b"));

const calls: number[] = [];
function make(): string[] {
  calls.push(1);
  return ["z"];
}
console.log("once", Array.isArray(make()), calls.length);
const flags: boolean[] = [Array.isArray(["a"]), Array.isArray("a"), Array.isArray(1)];
console.log("flags", flags[0], flags[1], flags[2]);

interface Opts {
  token: string | string[];
}
function count(o: Opts): number {
  if (typeof o.token === "string") return 1;
  else if (Array.isArray(o.token) && o.token.length > 0) return o.token.length;
  return 0;
}
console.log("prop", count({ token: "t" }), count({ token: ["a", "b"] }), count({ token: [] }));
