// error: must have a '[Symbol.iterator]()' method that returns an iterator.
// tsc: reject
for (const x of 5) console.log(x);
