// error: types 'true' and 'false' have no overlap
function next(): boolean {
  return true;
}
let b = false;
if ((b = next())) {
  if (b === false) console.log("false");
}
