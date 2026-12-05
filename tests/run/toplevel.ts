// Functions read top-level consts. Every call from the top-level code comes after the declarations
// that the callee reads, directly or through the functions it calls.
function describe(n: number): string {
  return PREFIX + n + " of " + names.length + ": " + nameAt(n);
}
function nameAt(i: number): string {
  return names[i] ?? DEFAULT;
}
const PREFIX = "#";
const DEFAULT: string = "none";
const names = ["a", "b"];
console.log(describe(1));
console.log(describe(5));

// A function can push to a top-level const array
const log: string[] = [];
function record(s: string): number {
  return log.push(s);
}
record("x");
record("y");
console.log(log.length, log[0], log[1]);

// A top-level const of a union type
function indexOf(a: string[], s: string): number | undefined {
  let i = 0;
  for (const x of a) {
    if (x === s) return i;
    i += 1;
  }
  return undefined;
}
const found = indexOf(names, "b");
const missing = indexOf(names, "z");
function show(): string {
  return "found " + (found ?? -1) + ", missing " + (missing ?? -1);
}
console.log(show());

// A value held only by a top-level const stays alive across garbage collections
const kept = ["k" + 1, "k" + 2];
function keptText(): string {
  return (kept[0] ?? "") + (kept[1] ?? "");
}
let garbage = 0;
while (garbage < 200000) {
  const tmp = ["t" + garbage];
  garbage += tmp.length;
}
console.log(keptText());
