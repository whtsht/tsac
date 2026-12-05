// error: types 'true' and 'false' have no overlap
// tsc: reject
let b = true;
while (b) {
  if (b === false) {
    console.log(b);
  }
  b = false;
}
