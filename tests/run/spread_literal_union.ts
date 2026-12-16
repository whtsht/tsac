type M = "a" | "b";
const xs: M[] = ["a", "b"];
const ys = [...xs];
const m: M = ys[1] ?? "a";
const zs: M[] = ys;
console.log(m, zs.length);
