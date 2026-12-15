// An array pattern reads the elements in order; a default value applies to an undefined element.
const [a, b] = [1, 2];
console.log("pair", a, b);

const [first, , third = 30, ...others] = [10, 20, undefined, 40, 50];
console.log("holes", first, third, others.length, others[0], others[1]);

const [short1, short2] = [1];
console.log("short", short1, short2);

const strings: string[] = ["x", "y", "z"];
const [s0, ...sRest] = strings;
console.log("rest", s0, sRest.join(","), sRest.length);
sRest.push("w");
console.log("slice is a copy", strings.length, sRest.length);

let [m = 0, n = 0] = [1, 2];
m += 10;
n = m + n;
console.log("let", m, n);

const [[p, q] = [0, 0], [r] = [9]] = [[1, 2], undefined];
console.log("nested", p, q, r);

const [h, ...[t1, t2]] = [1, 2, 3];
console.log("rest pattern", h, t1, t2);

const state = { calls: 0 };
function make(): number[] {
  state.calls += 1;
  return [state.calls, state.calls * 2];
}
const [c1, c2] = make();
console.log("evaluated once", state.calls, c1, c2);

function viaFunction(): string {
  const [x, y = "dflt"] = ["only"];
  return x + "/" + y;
}
console.log("function", viaFunction());

const [d1 = 5, d2 = 6] = [0, undefined];
console.log("zero is not undefined", d1, d2);

const [i = state.calls++, j = state.calls++] = [undefined, 100];
console.log("default evaluated lazily", i, j, state.calls);

for (let [lo = 0, hi = 0] = [0, 3]; lo < hi; lo += 1) console.log("for", lo, hi);

const fns: (() => number)[] = [];
for (const arr of [[1, 2], [3, 4]]) {
  const [u, v] = arr;
  fns.push(() => (u ?? 0) + (v ?? 0));
}
for (const f of fns) console.log("closure", f());
