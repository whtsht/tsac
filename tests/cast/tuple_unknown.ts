const t: [number, string] = [1, "a"];
const u: unknown = t;
console.log(t[0] * 2, t[1]);
const a = u as (number | string)[];
