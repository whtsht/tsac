// Bitwise operators convert their operands with ToInt32 or ToUint32. NaN and the infinities become 0,
// and other values are truncated toward zero and reduced modulo 2^32. Shift counts are taken modulo 32.
const values: number[] = [
  0,
  -0,
  1,
  -1,
  5.7,
  -5.7,
  2147483647,
  2147483648,
  -2147483648,
  -2147483649,
  4294967295,
  4294967296,
  4294967297,
  1e21,
  -1e21,
  0 / 0,
  1 / 0,
  -1 / 0,
];
for (const v of values) {
  console.log(v | 0, v >>> 0, ~v, v & 0xffff, v ^ 1, v << 1, v >> 1, v >>> 1);
}
const counts: number[] = [0, 1, 31, 32, 33, -1, 1.9, 0 / 0];
for (const c of counts) {
  console.log(1 << c, -8 >> c, -8 >>> c, 0x80000000 << c);
}
let seed = 74755;
for (let i = 0; i < 5; i++) {
  seed = (seed * 1309 + 13849) & 65535;
  console.log(seed);
}
let x = 0xff;
x &= 0x0f;
x |= 0x30;
x ^= 0x01;
x <<= 4;
x >>= 2;
x >>>= 1;
console.log(x);
let hash = -123456789;
hash = hash ^ (hash >>> 16);
console.log(hash);
console.log(1 + 2 & 3, 1 | 2 ^ 3 & 4, 1 << 2 + 1, ~~3.7, -~1);
