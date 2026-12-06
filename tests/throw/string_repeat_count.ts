// String.prototype.repeat throws a RangeError for a negative count; the preceding output is printed.
let n: number = -1;
if (n > 0) n = 1;
console.log("before");
console.log("ab".repeat(n));
