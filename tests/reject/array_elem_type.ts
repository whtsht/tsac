// error: is not assignable to type 'number'.
// tsc: reject
const a: number[] = [1, "a"];
console.log(a.length);
