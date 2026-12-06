// String.prototype.repeat throws a RangeError when the result would exceed V8's maximum string length
// (536870888 code units).
const big = "x".repeat(300000000);
console.log(big.length);
console.log(big.repeat(2).length);
