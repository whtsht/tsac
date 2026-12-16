// error: 'fill' is not supported on a tuple
const t: [number, string] = [1, "a"];
t.forEach((v, i, arr) => {
  if (i === 1) arr.fill(v);
});
const n: number = t[0];
console.log(n * 2);
