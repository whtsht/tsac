// Assigning a length that is not an integer 0 <= length < 2^32 throws a RangeError
const a = new Array<string | undefined>(2);
a.length = 1;
console.log(a.length);
a.length = 1.5;
console.log(a.length);
