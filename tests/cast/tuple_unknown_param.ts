function fill(u: unknown): void {
  const a = u as (number | string)[];
  a.fill("z");
}
const t: [number, string] = [1, "a"];
console.log(t[0] * 2);
fill(t);
