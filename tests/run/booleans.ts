// Boolean operators and comparisons, including narrowing that tsc accepts.
function ops(t: boolean, f: boolean): void {
  console.log(t && f, t || f, !t, !f, t === f, t !== f);
}
ops(true, false);
console.log(1 < 2, 2 <= 2, 3 > 4, 4 >= 5, 0 === -0, 0 / 0 === 0 / 0, 0 / 0 !== 0 / 0);

let done = false;
let count = 0;
while (!done) {
  count++;
  if (count === 3) {
    done = true;
  }
}
console.log(done, count);

function check(b: boolean, n: number): number {
  if (b) {
    if (n === 1) {
      return 1;
    } else if (n === 2) {
      return 2;
    }
    return 3;
  }
  if (b === false && n !== 0) {
    return 4;
  }
  return 5;
}
console.log(check(true, 1), check(true, 2), check(true, 9), check(false, 1), check(false, 0));
