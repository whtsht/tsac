// error: arrow functions cannot capture the 'let' variable of a 'for' statement that is assigned after its declaration ('i'); JavaScript copies it for each iteration, which tsac does not support yet
function f(): number {
  let n = 0;
  for (let i = 0; i < 3; i++) {
    const g = (): void => {
      i = 10;
    };
    g();
  }
  return n;
}
console.log(f());
