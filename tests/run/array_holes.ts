// Element assignment, new Array(len), length assignment and fill on arrays whose element type includes
// undefined. Holes read as undefined. Numbers that are not array indices name properties, which do not
// change the length.
const a = new Array<number | undefined>(3);
console.log(a.length, a[0], a[2], a[3]);
for (const v of a) console.log("elem", v);
a[1] = 10;
a[5] = 50;
console.log(a.length, a[1], a[4], a[5]);
console.log(a[1] = 11, a[1]);

const keys: number[] = [-1, 0.5, -0.5, 4294967295, 4294967296, 1 / 0, -1 / 0, 0 / 0];
let k = 0;
for (const key of keys) {
  a[key] = 100 + k;
  k += 1;
}
console.log("length", a.length);
for (const key of keys) console.log("key", key, a[key]);
a[-0] = 7;
console.log(a[0], a.length);

a.length = 2;
console.log(a.length, a[1], a[5], a[-1]);
a.length = 4;
console.log(a.length, a[1], a[2], a[3]);
console.log(a.pop(), a.length);

const flags = new Array<boolean | undefined>(10).fill(true);
flags.fill(false, 2, 4);
flags.fill(false, -2);
let line = "";
for (const f of flags) line += f === true ? "1" : "0";
console.log(line);
const nums: number[] = [1, 2, 3, 4, 5];
nums.fill(0, 1, -1);
console.log(nums[0], nums[1], nums[3], nums[4]);
const filled = new Array<number | undefined>(3).fill(7, 1);
console.log(filled[0], filled[1], filled[2]);

const order: string[] = [];
function arr(): (string | undefined)[] {
  order.push("array");
  return a2;
}
function idx(): number {
  order.push("index");
  return 1;
}
function val(): string {
  order.push("value");
  return "v";
}
const a2: (string | undefined)[] = [];
arr()[idx()] = val();
console.log("order:", order.join(","), a2.length, a2[0], a2[1]);

const b: (number | undefined)[] = [1, 2];
b[0] = 5;
const first = b[0];
console.log(first + 1);

const u = new Array<unknown>(2);
u[0] = "s";
u[1] = 3;
console.log(typeof u[0], typeof u[1], u.length);

// The sieve of Eratosthenes as in the Are We Fast Yet benchmark Sieve
const primes = new Array<boolean | undefined>(5000);
primes.fill(true);
let count = 0;
for (let i = 2; i <= 5000; i++) {
  if (primes[i - 1] === true) {
    count++;
    let j = i + i;
    while (j <= 5000) {
      primes[j - 1] = false;
      j += i;
    }
  }
}
console.log(count);
