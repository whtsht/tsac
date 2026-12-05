// error: types 'false' and 'true' have no overlap
// tsc: reject
const b = !true;
if (b === true) {
  console.log(b);
}
