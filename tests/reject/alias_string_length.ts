// error: types '0' and '1' have no overlap
const s = "ab";
const empty = s.length === 0;
if (empty) {
  if (s.length === 1) console.log("one");
}
