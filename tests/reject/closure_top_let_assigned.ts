// error: arrow functions cannot reference top-level variables that are assigned after their declaration yet ('n')
let n = 1;
const g = () => n;
n = 2;
console.log(g());
