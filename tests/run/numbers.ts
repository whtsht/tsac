// Number formatting (Number::toString and console.log's "-0") and IEEE 754 arithmetic.
console.log(0, -0, 1, -1, 0.5, 100, 1e21, 1e20, 123456789012345680000);
console.log(0.1, 0.1 + 0.2, 1 / 3, 2 / 3, 1e-6, 1e-7, 1.5e-7, 5e-324, 1.7976931348623157e308);
console.log(0 / 0, 1 / 0, -1 / 0, -0 * 1, 0 * -1);
console.log(9007199254740993, 2.5e-5, 123e-20, 4.35, 0.000001, 1234.5678e10);
console.log(7 % 3, -7 % 3, 7 % -3, 5.5 % 2, -0 % 5, 1 % 0, 3 % (1 / 0));
console.log(1 - 0.9, 3 * 1.1, 1e308 * 10, -1e308 * 10, 2 / -0);
console.log(Math.floor(2.7), Math.floor(-2.5), Math.floor(-0.5), Math.sqrt(2), Math.sqrt(-1));
let x = 10;
x += 5;
x -= 3;
x *= 2;
x /= 8;
x %= 2;
console.log(x, -x, +x);
let y = 1;
console.log(y++, y, ++y, y--, --y);
