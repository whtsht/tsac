// null is a value distinct from undefined. It narrows with === null, is skipped by ??, prints as
// "null", converts to the string "null" and has typeof "object".
interface Node {
  value: number;
  next: Node | null;
}

function sum(list: Node | null): number {
  let total = 0;
  let cur = list;
  while (cur !== null) {
    total += cur.value;
    cur = cur.next;
  }
  return total;
}

const list: Node = { value: 1, next: { value: 2, next: { value: 3, next: null } } };
console.log(sum(list), sum(null));

function describe(x: string | null | undefined): string {
  if (x === null) return "null";
  if (x === undefined) return "undefined";
  return "string " + x;
}
console.log("describe:", describe(null), describe(undefined), describe("a"));

const values: (number | null | undefined)[] = [1, null, undefined];
for (const v of values) {
  console.log(v, typeof v, "" + v, v ?? -1, v === null, v === undefined);
}

let n: number | null = null;
console.log(n);
n = 5;
console.log(n + 1);
const o: { a: number | null } = { a: null };
console.log(o.a === null ? "empty" : "full");
o.a = 2;
console.log(o.a ?? 0);
// The type of l ?? r excludes null and undefined from the type of l
function orDefault(x: string | null): string {
  const y: string = x ?? "default";
  return y;
}
console.log("orDefault:", orDefault(null), orDefault("given"));
const m = new Map<string, string | null>();
m.set("k", null);
console.log("map:", m.get("k"), m.get("missing"), m.get("k") ?? "default");
console.log(null === null, (null as number | null) === null);
const u: unknown = null;
console.log(typeof u);
