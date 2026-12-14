class Item {
  n: number;
  next: Item | null;
  constructor(n: number, next: Item | null) {
    this.n = n;
    this.next = next;
  }
}

class Slot {
  item: Item | undefined;
  label: string | null;
  constructor() {
    this.label = null;
  }
}

function sum(head: Item | null): number {
  let total = 0;
  let cur = head;
  while (cur !== null) {
    total += cur.n;
    cur = cur.next;
  }
  return total;
}
const list = new Item(1, new Item(2, new Item(3, null)));
console.log("sum", sum(list), sum(null));

const slot = new Slot();
console.log(
  "slot",
  slot.item === undefined,
  slot.item === null,
  slot.label === null,
  slot.label === undefined,
);
slot.item = list;
slot.label = "first";
if (slot.item !== undefined) console.log("item", slot.item.n);
console.log("label", slot.label);

function describe(x: Item | null | undefined): string {
  if (x === undefined) return "undefined";
  if (x === null) return "null";
  return "item " + x.n;
}
console.log("describe", describe(undefined), describe(null), describe(list));

function truthy(s: string | null | undefined): string {
  return s ? "yes" : "no";
}
console.log("truthy", truthy(""), truthy("a"), truthy(null), truthy(undefined));

function sameText(a: string | undefined, b: string | undefined): boolean {
  return a === b;
}
console.log("eq", sameText("ab", "a" + "b"), sameText(undefined, undefined), sameText("a", undefined));
function isQuote(c: string | null): boolean {
  return '"' === c;
}
function notSpace(c: string | null): boolean {
  return c !== " ";
}
console.log("eq", isQuote('"'), isQuote("x"), isQuote(null), notSpace(" "), notSpace(null), notSpace("a"));
function mixed(a: string | null, b: string | undefined): boolean {
  return a === b;
}
console.log("eq", mixed("q", "q"), mixed(null, undefined), mixed(null, "null"));
const other: Item | null = list.next;
console.log("eq", other === list, list === list, other !== null && other === list.next);

const NOTHING = null;
const MISSING = undefined;
function isNothing(x: Item | null): boolean {
  return NOTHING === x;
}
function isMissing(x: Item | undefined | null): boolean {
  return x === MISSING;
}
console.log(
  "const",
  isNothing(null),
  isNothing(list),
  isMissing(undefined),
  isMissing(null),
  isMissing(list),
);

function orDefault(s: string | undefined): string {
  return s ?? "default";
}
console.log("??", orDefault(undefined), orDefault(""), orDefault("given"));
function firstItem(a: Item | null, b: Item): Item {
  return a || b;
}
console.log("||", firstItem(null, list).n, firstItem(other, list).n);

function kind(x: Item[] | null | undefined): string {
  return typeof x;
}
console.log("typeof", kind(undefined), kind(null), kind([]));
const maybe: string | null = null;
const text: string | undefined = "t";
console.log("str", "s " + maybe + " " + text, maybe, text);

function widen(x: Item | null): Item | number | null {
  return x;
}
function narrow(x: Item | number | null): Item | null {
  if (typeof x === "number") return null;
  return x;
}
const w = widen(list);
const back = narrow(w);
console.log("widen", back === list, narrow(widen(null)) === null, narrow(7) === null);
const anything: unknown = slot.item;
console.log("unknown", (anything as Item).n, typeof anything);

const asItem = other as Item;
console.log("as", asItem.n);

const byName = new Map<string, Item | null>();
byName.set("a", list);
byName.set("b", null);
for (const [k, v] of byName) console.log("map", k, v === null ? "null" : v.n);
const got = byName.get("a");
if (got !== undefined && got !== null) console.log("get", got.n);
const items: (Item | undefined)[] = [list, undefined];
for (const it of items) console.log("elem", it === undefined ? "undefined" : it.n);
items.forEach((it: Item | undefined, i: number) => {
  console.log("forEach", i, it === undefined);
});
const first = items[0];
if (first !== undefined) console.log("index", first.n);

function counter(start: Item | undefined): () => number {
  return () => start === undefined ? -1 : start.n;
}
console.log("closure", counter(list)(), counter(undefined)());
function opt(x?: string): string {
  return x === undefined ? "none" : x;
}
console.log("optional", opt(), opt("s"));

let callback: (() => string) | null = null;
console.log("fn", callback === null);
callback = () => "called";
if (callback !== null) console.log("fn", callback());
let table: Map<string, number> | undefined = undefined;
console.log("map", table === undefined);
table = new Map<string, number>();
table.set("x", 1);
if (table !== undefined) console.log("map", table.size);

type Lit = { k: "num"; lit: number | undefined } | { k: "str"; lit: string | undefined } | {
  k: "item";
  lit: Item | null;
};
const lits: Lit[] = [
  { k: "num", lit: 4 },
  { k: "str", lit: "four" },
  { k: "str", lit: undefined },
  { k: "item", lit: list },
  { k: "item", lit: null },
];
for (const l of lits) {
  const v = l.lit;
  console.log("lit", l.k, typeof v, v === undefined, v === null);
}
