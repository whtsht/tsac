// error: array literals with elisions are rejected because they create holes
const a = [1, , 2];
console.log(a.length);
