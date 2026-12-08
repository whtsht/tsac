// error: arrow functions cannot capture the 'let' variable of a 'for' statement that is assigned after its declaration ('i'); JavaScript copies it for each iteration, which tsac does not support yet
function f(): number {
  const fs: (() => number)[] = [];
  for (let i = 0; i < 3; i++) fs.push(() => i);
  return fs.length;
}
console.log(f());
