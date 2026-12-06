// A set that adds a key throws a RangeError when the map's table is full with 2^24 entries, deleted
// entries included, and fewer than half of them are deleted; with at least half deleted, the table is
// rebuilt without them (V8's limit and growth rule, measured with Deno).
const n = 16777216;
const m = new Map<number, boolean>();
for (let i = 0; i < n; i++) m.set(i, true);
for (let i = 0; i < n / 2; i++) m.delete(i);
m.set(-1, true);
console.log(m.size);
for (let i = 0; i < n / 2 - 1; i++) m.set(n + i, true);
console.log(m.size);
m.delete(-1);
console.log(m.size);
m.set(n / 2, false);
console.log("an existing key can be updated");
m.set(-2, true);
console.log("not reached");
