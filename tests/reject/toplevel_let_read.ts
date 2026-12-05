// error: referencing top-level 'let' variables from functions is not supported yet
// tsc: accept
let count = 0;
function get(): number {
  return count;
}
console.log(get());
