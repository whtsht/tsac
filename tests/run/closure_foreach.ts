// Array.prototype.forEach: the callback gets the element, the index and the array; holes and indices at or
// beyond the current length are skipped, and elements added during the iteration are not visited

const xs: number[] = [10, 20, 30];
xs.forEach((v, i, a) => {
  console.log("visit", i, v, a.length);
  if (i === 0) a.push(40);
});
console.log(xs.length);

const holes: (string | undefined)[] = ["a", undefined];
holes[4] = "e";
holes.forEach((s, i) => {
  console.log("slot", i, s === undefined ? "undefined" : s);
});

// Shortening the array during the iteration
const ys: (number | undefined)[] = [1, 2, 3, 4];
ys.forEach((v, i) => {
  console.log("y", i, v === undefined ? -1 : v);
  if (i === 1) ys.length = 2;
});

// A function value with fewer parameters and a return value, which forEach discards
function square(v: number): number {
  return v * v;
}
const sq = (v: number) => square(v);
const half = (v: number): number => {
  return v / 2;
};
[1, 2, 3].forEach(sq);
[4, 5].forEach(half);
[1, 2, 3].forEach((v) => console.log("sq", sq(v), half(v)));

class Body {
  declare x: number;
  declare vx: number;
  constructor(x: number, vx: number) {
    this.x = x;
    this.vx = vx;
  }
}
const bodies = [new Body(0, 1), new Body(10, -2)];
const dt = 0.5;
bodies.forEach((b) => {
  b.x += dt * b.vx;
});
console.log((bodies[0] as Body).x, (bodies[1] as Body).x);
