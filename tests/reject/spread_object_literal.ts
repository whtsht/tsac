// error: spread syntax is not supported in an object literal
const a = { x: 1 };
const b = { ...a, y: 2 };
console.log(b.y);
