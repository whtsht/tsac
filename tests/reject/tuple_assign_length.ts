// error: assignment to 'length' is not supported on a tuple
const t: [number, string | undefined] = [1, "a"];
t.length = 0;
t.length = 2;
const n: number = t[0];
console.log(n * 2);
