// Array.prototype.join throws a RangeError when the result would exceed V8's maximum string length.
const big = "x".repeat(300000000);
const parts: string[] = [big, big];
console.log(parts.join("").length);
