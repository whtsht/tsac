// error: is not assignable to type 'number'.
// tsc: reject
let a = [1];
a = ["x"];
console.log(a.length);
