function fill(x: [number, string] | (number | string)[]): void {
  console.log(x.length);
  (x as (number | string)[]).fill("z");
}
const t: [number, string] = [1, "a"];
fill(t);
