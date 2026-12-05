// error: types '1' and '2' have no overlap
// tsc: reject
// tsc inlines five aliased conditions into one another
let x = 1;
const c1 = x === 1;
const c2 = c1;
const c3 = c2 && c2;
const c4 = !c3;
const c5 = !c4;
if (c5) {
  if (x === 2) console.log("two");
}
