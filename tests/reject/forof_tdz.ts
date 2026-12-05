// error: used before its declaration.
// tsc: reject
const x = [1];
for (const x of [x.length]) console.log(x);
