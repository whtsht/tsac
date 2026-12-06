// error: arrow functions cannot capture variables that are assigned after their declaration yet ('i')
// JavaScript creates a copy of i for each iteration, which tsac does not support yet
function f(): number {
  const fs: (() => number)[] = [];
  for (let i = 0; i < 3; i++) fs.push(() => i);
  return fs.length;
}
console.log(f());
