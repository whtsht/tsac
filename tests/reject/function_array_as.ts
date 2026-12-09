// error: 'as' with arrays of function types is not supported yet
type F = () => number;
const u: unknown = [1];
const fs = u as F[];
console.log(fs.length);
