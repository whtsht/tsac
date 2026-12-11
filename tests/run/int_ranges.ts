// Numbers that range analysis stores as int32_t must behave as doubles.

class Rng {
  seed: number;
  constructor() {
    this.seed = 74755;
  }
  next(): number {
    this.seed = (this.seed * 1309 + 13849) & 65535;
    return this.seed;
  }
}

const rng = new Rng();
let total = 0;
for (let i = 0; i < 1000; i++) total += rng.next() % 10;
console.log("rng", total, rng.seed % 500 - 150);

// A counter whose bound is not an integer stays a double
let half = 0;
for (let i = 0; i < 3.5; i += 1) half = i;
console.log("half", half);

// Sums that leave the range of int32_t
let big = 2147483600;
for (let i = 0; i < 100; i++) big = big + 1;
console.log("big", big, big * 2, big | 0);
let small = -2147483600;
for (let i = 0; i < 100; i++) small = small - 1;
console.log("small", small);

// Results that int32_t arithmetic would give differently: -0, negative remainders, division, >>>
const four = 4;
const zero = 0;
console.log("minus zero", 1 / (-four % 2), 1 / (zero * -1), 1 / (zero - 0));
console.log("rem", -7 % 3, 7 % -3, 7 / 2, 7 % 2.5);
console.log("shift", -1 >>> 0, (-1 >>> 0) + 1, 1 << 31, (1 << 31) - 1);

// Products that overflow int32_t
let p = 1;
for (let i = 0; i < 40; i++) p = p * 3;
console.log("product", p);
let q = 65536;
const r = q * q;
q = q * 2;
console.log("square", r, q);

// Indices that are int32_t: inside, past the end, holes
const xs: number[] = [10, 20, 30];
let sum = 0;
for (let i = 0; i < 5; i++) sum += xs[i] ?? 100;
const holes: (number | undefined)[] = new Array(4);
for (let i = 0; i < 2; i++) holes[i] = i;
holes[6] = 6;
let defined = 0;
for (let i = 0; i < holes.length; i++) {
  if (holes[i] !== undefined) defined += 1;
}
console.log("index", sum, holes.length, defined);

// A counting loop whose counter the body also assigns
let steps = 0;
for (let i = 0; i < 10; i++) {
  if (i === 3) i = 7.5;
  steps += 1;
}
console.log("steps", steps);

// A counting loop that runs down
let down = 0;
for (let i = 10; i > 0; i -= 3) down += i;
console.log("down", down);

// Comparisons of integers
let lt = 0;
for (let i = -3; i <= 3; i++) {
  if (i < 0) lt += 1;
  if (i === 0) lt += 10;
}
console.log("cmp", lt);

// Bitwise operators on numbers that are not integers
const f = 2.75;
console.log("bits", f & 3, f | 0, f ^ 1, ~f);

// Properties of the same name in different types share one range
class Cell {
  count: number;
  constructor() {
    this.count = 3;
  }
}
const cell = new Cell();
const other = { count: 4 };
other.count = 0.5;
console.log("props", cell.count % 2, other.count % 2);
const point = { px: 6 };
point.px = point.px * 7;
console.log("objlit", point.px % 4);

// An inlined function whose returned values are integers
function pick(k: number): number {
  if (k > 2) return 5;
  return 9;
}
console.log("inline", (pick(1) + pick(3)) % 4);

// While loops whose counter grows by a variable step
const sieved = new Array<boolean | undefined>(40).fill(true);
let marks = 0;
for (let i = 2; i <= 40; i += 1) {
  let k = i + i;
  while (k <= 40) {
    sieved[k - 1] = false;
    marks += 1;
    k += i;
  }
}
console.log("while step", marks, sieved[2], sieved[3]);
let fractional = 0;
let fstep = 0.5;
while (fractional < 3) {
  fractional += fstep;
  fstep = 1;
}
console.log("while fraction", fractional);
let wide = 2147483600;
let wstep = 1;
while (wide < 2147483647) {
  wide += wstep;
  wstep = 60;
}
console.log("while overflow", wide, wide % 7);
let back = 10;
let bstep = 3;
while (back < 20) {
  back += bstep;
  bstep = bstep === 3 ? -1 : 3;
}
console.log("while negative step", back);
let twiceUpdated = 0;
while (twiceUpdated < 10) {
  twiceUpdated += 3;
  twiceUpdated = twiceUpdated * 1.5;
}
console.log("while two updates", twiceUpdated);

// Integer indices that can be negative name no element
const signed = new Array<number | undefined>(3).fill(1);
for (let i = -2; i < 3; i++) signed[i] = i * 10;
let signedSum = 0;
for (let i = -2; i < 3; i++) signedSum += signed[i] ?? 100;
const dense = [4, 5, 6];
let denseSum = 0;
for (let i = -2; i < 3; i++) denseSum += dense[i] ?? 100;
console.log("negative index", signed.length, signedSum, signed[-1], denseSum);
