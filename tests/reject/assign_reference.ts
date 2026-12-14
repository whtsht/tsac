// error: types '1' and '2' have no overlap
function next(): number {
  return 1;
}
let x = 0;
if ((x = next()) === 1) {
  if (x === 2) console.log("two");
}
