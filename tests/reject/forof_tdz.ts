// error: used before its declaration.
const x = [1];
for (const x of [x.length]) console.log(x);
