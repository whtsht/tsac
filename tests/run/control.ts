// if / while / for / break / continue, including nested loops.
let sum = 0;
let i = 0;
while (i < 10) {
  i++;
  if (i === 3) {
    continue;
  }
  if (i > 7) {
    break;
  }
  sum += i;
}
console.log(sum, i);

for (let a = 0; a < 3; a++) {
  for (let b = 0; b < 3; b++) {
    if (b === a) {
      continue;
    }
    console.log(a, b);
  }
}

let n = 0;
for (;;) {
  n++;
  if (n >= 5) break;
}
console.log(n);

let k = 100;
for (k = 0; k < 3; k += 1) {
  console.log(k);
}
console.log(k);

if (sum > 100) {
  console.log(1);
} else if (sum > 10) {
  console.log(2);
} else {
  console.log(3);
}
