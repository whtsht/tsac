// error: An object literal cannot have multiple properties with the same name.
// tsc: reject
const o = { a: 1, a: 2 };
console.log(o.a);
