// error: types 'true' and 'false' have no overlap
// tsc: reject
// An assignment used as a condition narrows the assigned variable by truthiness
function next(): boolean {
  return true;
}
let b = false;
if ((b = next())) {
  if (b === false) console.log("false");
}
