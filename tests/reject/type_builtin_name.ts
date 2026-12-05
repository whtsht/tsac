// error: Type alias name cannot be 'number'.
// tsc: reject
type number = string;
const x: number = "a";
console.log(x);
