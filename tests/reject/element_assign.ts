// error: assignment to properties or elements is not supported
// tsc: accept
const a = [1];
a[0] = 2;
console.log(a.length);
