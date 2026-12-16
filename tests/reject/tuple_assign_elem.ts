// error: assignment to elements of a tuple is not supported
const t: [number | undefined, string | undefined] = [1, "a"];
let i = 0;
t[i] = "zz";
const n = t[0];
console.log(n === undefined ? 0 : n * 2);
