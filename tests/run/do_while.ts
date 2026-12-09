// do-while runs the body before the condition; continue goes to the condition
let i = 0;
do {
  i += 1;
} while (i < 3);
console.log(i);

let n = 10;
do {
  n += 1;
} while (n < 5);
console.log(n);

let odd = 0;
let k = 0;
do {
  k += 1;
  if (k % 2 === 0) continue;
  odd += 1;
} while (k < 7);
console.log(odd);

let s: string | undefined = undefined;
do {
  if (s === undefined) s = "a";
  else s = s + "b";
} while (s.length < 3);
console.log(s);

function firstPositive(xs: number[]): number {
  let j = 0;
  do {
    const x = xs[j];
    if (x !== undefined && x > 0) return x;
    j += 1;
  } while (j < xs.length);
  return -1;
}
console.log(firstPositive([-1, 0, 4]), firstPositive([-2]));
