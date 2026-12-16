function pair<A, B>(a: A, b: B): [A, B] {
  return [a, b];
}
const t = pair(1, "a");
const u: unknown = t;
console.log(t[0] * 2, t[1]);
const a = u as (number | string)[];
