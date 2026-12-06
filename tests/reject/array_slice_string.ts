// error: Argument of type '"1"' is not assignable to parameter of type 'number'.
// tsc: reject
const a = [1];
console.log(a.slice("1").length);
