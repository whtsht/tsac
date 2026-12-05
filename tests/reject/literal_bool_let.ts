// error: types 'false' and 'true' have no overlap
// tsc: reject
let b = false;
if (b === true) {
  console.log(1);
}
