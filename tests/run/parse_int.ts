const inputs: string[] = [
  "42",
  "  -17abc",
  "+8",
  "\t\n  ﻿12",
  "0x1F",
  "0X1f",
  "-0x10",
  "0x",
  "",
  "abc",
  "-",
  "-0",
  "0",
  "000123",
  "3.99",
  "1e3",
  "9007199254740993",
  "123456789012345678901234567890",
  "1".repeat(400),
  "0".repeat(400) + "5",
  "١",
];
for (const s of inputs) console.log(parseInt(s), 1 / parseInt(s));
const radixes: number[] = [0, 1, 2, 8, 10, 16, 36, 37, -1, 2.9, 0 / 0, 4294967312];
for (const r of radixes) console.log("radix", r, parseInt("1010", r), parseInt("0x1z", r), parseInt("Zz", r));
console.log(parseInt("1".repeat(60), 2), parseInt("fffffffffffff8", 16), parseInt("1fffffffffffff1", 16));
console.log(parseInt("zzzzzzzzzzzzzzzzzzzz", 36), parseInt("12345670123456701234567", 8));
console.log(parseInt("2222222222222222222222222222222222222222", 3), parseInt("abcdefghij0123456789", 23));
console.log(parseInt("vvvvvvvvvvvvvvvv", 32), parseInt("3333333333333333333333333333333", 4));
