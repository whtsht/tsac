// error: This comparison appears to be unintentional because the types '0' and '1' have no overlap.
// tsc: reject
const m = new Map<string, number>();
const empty = m.size === 0;
if (empty) {
  m.set("a", 1);
  if (m.size === 1) console.log("one");
}
