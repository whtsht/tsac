// unknown (and any, which tsac treats as unknown), typeof and as.
function describe(x: unknown): string {
  if (typeof x === "number") return "number " + (x + 1);
  if (typeof x === "string") return "string of length " + x.length;
  if (typeof x === "boolean") return "boolean " + !x;
  if (typeof x === "undefined") return "undefined";
  return "other";
}
const values: unknown[] = [1, "ab", true, undefined, [1, 2]];
values.push(-0);
for (const v of values) console.log(typeof v, describe(v));

// typeof on values that are not tagged is known statically
const n = 5;
const s = "s";
const arr = [1];
console.log(typeof n, typeof s, typeof arr, typeof (n > 1), typeof undefined);
console.log(typeof n === "number", typeof s === "number", "object" === typeof arr, typeof arr !== "object");

// Narrowing of unions by typeof, including through an aliased condition
function size(x: number | string | undefined): number {
  const isString = typeof x === "string";
  if (isString) return x.length;
  if (typeof x !== "number") return -1;
  return x;
}
console.log(size("abc"), size(4), size(undefined));
function count(a: number[] | undefined): number {
  if (typeof a === "object") return a.length;
  return 0;
}
console.log(count([1, 2, 3]), count(undefined));

// as: upcasts box the value; downcasts check it at run time
const u: unknown = 42;
const back = u as number;
console.log(back * 2);
const maybe: number | undefined = 3 as number | undefined;
const sure = maybe as number;
console.log(sure + 1);
const anyValue: any = "text";
console.log((anyValue as string).length);
const nested = [[1], [2, 3]] as unknown;
const restored = nested as number[][];
for (const row of restored) console.log(row.length);
const empty = [] as string[];
empty.push("x");
console.log(empty.length);
function either(b: boolean): number[] | string[] {
  if (b) return [1, 2];
  return ["a"];
}
const ns = either(true) as number[];
console.log(ns.length, typeof either(false));

// unknown values can be stored, passed and returned
function id(x: unknown): unknown {
  return x;
}
let w: unknown = id(1);
w = id("x");
w = [true];
console.log(typeof w, typeof id(undefined));
function nothing(b: boolean): unknown {
  if (b) return 1;
}
function none(): undefined {}
console.log(typeof nothing(false), typeof none());
