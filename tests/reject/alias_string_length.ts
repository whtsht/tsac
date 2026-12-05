// error: types '0' and '1' have no overlap
// tsc: reject
// String's length is readonly, so `s.length` of a constant s is narrowed through an alias
const s = "ab";
const empty = s.length === 0;
if (empty) {
  if (s.length === 1) console.log("one");
}
