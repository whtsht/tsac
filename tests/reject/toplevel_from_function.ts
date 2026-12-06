// error: referencing top-level 'let' variables from functions is not supported yet
let count = 0;
function inc(): void {
  count++;
}
inc();
console.log(count);
